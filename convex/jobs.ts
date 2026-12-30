import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { sure } from "./checks";
import { askForWhole } from "./model";
import type { NoReply, Problem, Which, WholeRequest } from "./model";
import { modelFor } from "./modelSettings";
import { internalMutation, internalQuery } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { clearSomeText } from "./clearText";
import schema, { which } from "./schema";
import { sleep } from "./sleep";

/**
 * The app's own list of long work, because Convex doesn't repeat an action that
 * a restart cuts short. One job of each kind runs at a time, the oldest first.
 * Whatever puts Concepts on the map counts as one kind: drafting a map for a goal,
 * finding a Chapter's Concepts, and adding one from a Thread.
 * Only pages are read several at a time, and the one the Learner opened last
 * goes first. What the Learner started comes before what a button does for a whole book.
 */

const CHECK_EVERY_MS = 3000;
// How soon a request to a model finds out that its try is over.
const LOOK_EVERY_MS = 2000;
// A file that brings Convex down must not do so for ever.
const MAX_BROKEN = 3;
// A paused job is tried again after this long, then after four times as long each time.
const FIRST_PAUSE_MS = 15_000;
const LONGEST_PAUSE_MS = 6 * 60 * 60_000;
const RESUMED_AT_ONCE = 100;
// Of one kind and status, or of all that are running.
const MAX_UNFINISHED = 1000;
// A page takes a model about 10 seconds. Each runs a Claude Code of its own.
const PAGES_AT_ONCE = 5;
// Of one Source.
export const MAX_PAGES = 5000;

/** One try at a job. A try that was given up can't save anything any more. */
export const attempt = v.object({ job: v.id("jobs"), attempt: v.number() });
export type Attempt = Infer<typeof attempt>;

/** How far finding a Chapter's Concepts has got, by the status of its job. */
export const FINDING_STATES = { waiting: "queued", running: "finding", paused: "waiting", done: "found", failed: "not_found" } as const;
export const findingState = v.union(v.literal("queued"), v.literal("finding"), v.literal("waiting"), v.literal("found"), v.literal("not_found"));

type OfSource = { owner: string; project: Id<"projects">; source: Id<"sources"> };
type OfProject = Omit<OfSource, "source">;
type Task = Doc<"jobs">["task"];
/** What isn't done with a Source. */
type Draft = Extract<Task, { kind: "draft_map" | "add_concept" }>;

type Kind = Doc<"jobs">["task"]["kind"];
const ALL_KINDS: Kind[] = schema.tables.jobs.validator.fields.task.members.map(({ fields }) => fields.kind.value);

// Each adds Concepts by what is on the map. Two at a time could both make the same one. The first go first, because
// the Learner waits for those: for one Concept, or for a map with nothing else to do yet.
const MAPPING: Kind[] = ["add_concept", "draft_map", "find_concepts"];

/** Has something done with a Source when its turn comes. */
export async function addJob(ctx: MutationCtx, ofSource: OfSource, task: Exclude<Task, Draft>) {
  await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0 });
  await startNext(ctx, task.kind);
}

/** Has Concepts drafted, and returns the job. */
export async function addDraft(ctx: MutationCtx, ofProject: OfProject, task: Draft) {
  const job = await ctx.db.insert("jobs", { ...ofProject, task, status: "waiting", attempts: 0 });
  await startNext(ctx, task.kind);
  return job;
}

/** Has a map that isn't there yet drafted for this goal, and now. What a model is writing for another goal is given up. */
export async function draftFor(ctx: MutationCtx, job: Doc<"jobs">, goal: string) {
  const isOther = job.task.kind === "draft_map" && job.task.goal !== goal;
  if (job.status === "running" && isOther && job.run) await cancelRun(ctx, job.run);
  if (isOther) await ctx.db.patch(job._id, { task: { kind: "draft_map", goal }, broken: undefined });
  if (isOther || job.status === "paused" || job.status === "failed") await repeatJob(ctx, job);
}

/** The last map that was drafted for a Project, or is to be. */
export function latestDraft(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("jobs")
    .withIndex("by_project", (q) => q.eq("project", project))
    .order("desc")
    .filter((q) => q.eq(q.field("task.kind"), "draft_map"))
    .first();
}

/** Has pages of a Chapter read, except those that were to be read for another one. */
export async function addPages(ctx: MutationCtx, ofSource: OfSource, chapter: Id<"chapters">, pages: number[]) {
  // They shouldn't wait hours for a page that alone gets no answer.
  for (const job of await unexplained(ctx)) await resumeJob(ctx, job);
  for (const page of pages) {
    const task = { kind: "read_page" as const, chapter, page };
    const existing = await pageJob(ctx, ofSource.source, page);
    // One that the whole book's button asked for is the Chapter's now, unless it is done.
    if (existing?.forBook !== undefined && !isOver(existing)) await ctx.db.patch(existing._id, { task, forBook: undefined });
    if (existing) continue;
    await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0 });
  }
  await startNext(ctx, "read_page");
}

/** Has pages read for the whole book. None of them may have been given to read already. */
export async function addBookPages(ctx: MutationCtx, ofSource: OfSource, pages: number[]) {
  for (const job of await unexplained(ctx)) await resumeJob(ctx, job);
  const forBook = Date.now();
  for (const page of pages) {
    const task = { kind: "read_page" as const, page };
    await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0, forBook });
  }
  await startNext(ctx, "read_page");
}

/** Has the Concepts of these Chapters found for the whole book, in this order. One that failed goes on from what it had. */
export async function addBookChapters(ctx: MutationCtx, ofSource: OfSource, chapters: Id<"chapters">[]) {
  const forBook = Date.now();
  for (const chapter of chapters) {
    const job = await conceptsJob(ctx, chapter);
    if (job?.status === "failed") {
      const anew = { status: "waiting" as const, broken: undefined, problem: undefined };
      await ctx.db.patch(job._id, { ...anew, forBook, startedAt: startedAt(job) });
    } else if (!job) {
      const task = { kind: "find_concepts" as const, chapter };
      await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0, forBook });
    }
  }
  await startNext(ctx, "find_concepts");
}

/** Makes a Chapter whose Concepts were found for the whole book, or are to be, one that the Learner started. */
export async function startFound(ctx: MutationCtx, job: Doc<"jobs">) {
  // While it is running or once it is done, it still counts for the book.
  const isLeft = isWaiting(job) || job.status === "failed";
  await ctx.db.patch(job._id, { startedAt: Date.now(), ...(isLeft && { forBook: undefined }) });
  if (isLeft) await repeatJob(ctx, job);
}

/** What a button does for a whole book. */
type BookKind = "read_page" | "find_concepts";

/** The jobs of those groups that aren't done as a whole. */
export function notOver(together: Map<unknown, Doc<"jobs">[]>) {
  return [...together.values()].filter((some) => !some.every(isOver)).flat();
}

/** What has been done of the pages or Chapters that the button is at now, or null if it is at none. */
export async function bookProgress(ctx: QueryCtx, source: Id<"sources">, kind: BookKind) {
  const jobs = (await jobsOf(ctx, source, kind)).filter(({ forBook }) => forBook !== undefined);
  // What an earlier press had done doesn't count again.
  const current = notOver(Map.groupBy(jobs, ({ forBook }) => forBook));
  if (current.length === 0) return null;
  const problem = problemOf(await firstWith(ctx, "paused", kind));
  return { done: current.filter(isOver).length, of: current.length, canStop: current.some(canDrop), problem };
}

/** Drops what a button is still to do for a book and hasn't begun. */
export async function stopBook(ctx: MutationCtx, source: Id<"sources">, kind: BookKind) {
  const dropped = (await jobsOf(ctx, source, kind)).filter(canDrop);
  for (const { _id } of dropped) await ctx.db.delete(_id);
  // The one that was put off may have kept others waiting too, for a reason that still holds.
  const problem = dropped.find(({ status }) => status === "paused")?.waitsFor;
  if (problem) await (kind === "read_page" ? pausePages : pauseBook)(ctx, problem);
  await startNext(ctx, kind);
}

/** Whether a job is for the whole book alone and hasn't begun. A Chapter that a part was done of has. */
function canDrop(job: Doc<"jobs">) {
  const hasBegun = job.fromPage !== undefined || job.firstReply !== undefined;
  return job.forBook !== undefined && job.startedAt === undefined && isWaiting(job) && !hasBegun;
}

export function jobsOf(ctx: QueryCtx, source: Id<"sources">, kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", kind))
    .take(MAX_PAGES);
}

/**
 * Has pages read by the vision model whether or not they were before, for the Learner. One that still waits or
 * is being read isn't read twice, but the model asked for last is the one that reads it. While some of a
 * Chapter are still to be read again, asking for it once more doesn't start over with those that are done.
 */
export async function readPagesAgain(
  ctx: MutationCtx,
  ofSource: OfSource,
  pages: number[],
  { stronger, goFirst = false }: { stronger: boolean; goFirst?: boolean },
) {
  for (const job of await unexplained(ctx)) await resumeJob(ctx, job);
  const againAt = Date.now();
  // It is no longer only for the whole book.
  const first = { forBook: undefined, ...(goFirst && { openedAt: againAt }) };
  const by = { stronger: stronger ? (true as const) : undefined };
  const jobs = await Promise.all(pages.map((page) => pageJob(ctx, ofSource.source, page)));
  const askedAt = (job: Doc<"jobs"> | null) => (job?.task.kind === "read_page" ? job.task.againAt : undefined);
  const underWay = new Set(jobs.filter((job) => job && !isOver(job)).map(askedAt));
  underWay.delete(undefined);
  for (const [i, page] of pages.entries()) {
    const job = jobs[i];
    if (!job || isOver(job)) {
      if (job?.task.kind === "read_page" && underWay.has(job.task.againAt) && job.task.stronger === by.stronger) continue;
      // A new one, so that nothing of the last reading counts against it.
      if (job) await ctx.db.delete(job._id);
      const task = { kind: "read_page" as const, page, againAt, ...by };
      await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0, ...first });
      continue;
    }
    await ctx.db.patch(job._id, first);
    if (job.task.kind !== "read_page" || job.task.stronger === by.stronger) continue;
    if (job.status === "running" && job.run) await cancelRun(ctx, job.run);
    await ctx.db.patch(job._id, {
      task: { ...job.task, ...by },
      // If no model can answer, this one can't either.
      status: job.status === "paused" ? "paused" : "waiting",
      misread: undefined,
      broken: undefined,
      othersAnswered: undefined,
    });
  }
  await startNext(ctx, "read_page");
}

/** The pages from one to another that the vision model was given to read. */
export async function pagesWithJob(ctx: QueryCtx, source: Id<"sources">, first: number, last: number) {
  const jobs = await ctx.db
    .query("jobs")
    .withIndex("by_source", (q) =>
      q.eq("source", source).eq("task.kind", "read_page").gte("task.page", first).lte("task.page", last),
    )
    .take(MAX_PAGES);
  return jobs.flatMap(({ task }) => (task.kind === "read_page" ? [task.page] : []));
}

/** The job that reads a page, if the page was chosen for it. */
export function pageJob(ctx: QueryCtx, source: Id<"sources">, page: number) {
  return ctx.db
    .query("jobs")
    .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", "read_page").eq("task.page", page))
    .first();
}

export function latestJob(ctx: QueryCtx, source: Id<"sources">, kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", kind))
    .order("desc")
    .first();
}

/** The job that finds a Chapter's Concepts for the first time, if they were ever looked for. */
export function conceptsJob(ctx: QueryCtx, chapter: Id<"chapters">) {
  return ofChapter(ctx, chapter, "find_concepts").filter((q) => q.eq(q.field("task.again"), undefined)).first();
}

/** The job that finds them again, if the Learner asked for that and hasn't put its outcome away. */
export function againJob(ctx: QueryCtx, chapter: Id<"chapters">) {
  return ofChapter(ctx, chapter, "find_concepts").filter((q) => q.eq(q.field("task.again"), true)).first();
}

/** When the Learner started the Chapter of the job that finds its Concepts. Never, if only the whole book's button did. */
export function startedAt(job: Doc<"jobs"> | null) {
  return job?.startedAt ?? (job?.forBook === undefined ? job?._creationTime : undefined);
}

export function isStarted(job: Doc<"jobs"> | null) {
  return startedAt(job) !== undefined;
}

/** The job that chooses which of a Chapter's pages the vision model reads. The sample's Chapters never had one. */
export function choiceJob(ctx: QueryCtx, chapter: Id<"chapters">) {
  return ofChapter(ctx, chapter, "choose_pages").first();
}

/** The jobs of a Chapter, the latest first. */
function ofChapter(ctx: QueryCtx, chapter: Id<"chapters">, kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_chapter", (q) => q.eq("task.chapter", chapter).eq("task.kind", kind))
    .order("desc");
}

/** Why a job waits or failed, if it did. */
export function problemOf(job: Doc<"jobs"> | null): Problem | undefined {
  return job?.waitsFor ?? (job?.problem ? { message: job.problem } : undefined);
}

/** The job, which is for a Source, or an error if this try is over. */
export async function requireAttempt(ctx: QueryCtx, args: Attempt) {
  const job = await requireRunning(ctx, args);
  return { ...job, source: sure(job.source) };
}

/** The same for one that drafts a map. */
export async function requireDraft(ctx: QueryCtx, args: Attempt) {
  const { task, ...job } = await requireRunning(ctx, args);
  if (task.kind !== "draft_map") throw new Error("This job doesn't draft a map.");
  return { ...job, task };
}

/** The same for one that adds a Concept from a Thread. */
export async function requireAddition(ctx: QueryCtx, args: Attempt) {
  const { task, ...job } = await requireRunning(ctx, args);
  if (task.kind !== "add_concept") throw new Error("This job doesn't add a Concept from a Thread.");
  return { ...job, task };
}

async function requireRunning(ctx: QueryCtx, { job: id, attempt }: Attempt) {
  const job = await ctx.db.get(id);
  if (!job || !isRunning(job, attempt)) throw new Error("Another try has taken this one's place.");
  return job;
}

/** Whether this try goes on. */
export const goesOn = internalQuery({
  args: attempt,
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.job);
    return job !== null && isRunning(job, args.attempt);
  },
});

const modelJob = v.union(v.literal("concept_map"), v.literal("reading"), v.literal("careful_reading"));

/** The model that this try is to ask. */
export const modelOf = internalQuery({
  args: { ...attempt.fields, for: modelJob },
  returns: which,
  handler: async (ctx, { for: job, ...args }) => await modelFor(ctx, (await requireRunning(ctx, args)).owner, job),
});

/** Asks a model for a job that takes one request. */
export async function askForJob(ctx: ActionCtx, attempt: Attempt, job: Infer<typeof modelJob>, request: WholeRequest) {
  const which: Which = await ctx.runQuery(internal.jobs.modelOf, { ...attempt, for: job });
  return await askWith(ctx, attempt, job, which, request);
}

/** Asks this model for a job, and breaks the request off once this try is over, because each costs the Learner something. */
export async function askWith(
  ctx: ActionCtx,
  attempt: Attempt,
  job: Infer<typeof modelJob>,
  which: Which,
  request: WholeRequest,
) {
  const stop = new AbortController();
  const answer = askForWhole(job, which, request, stop.signal);
  for (;;) {
    const end = await Promise.race([answer, sleep(LOOK_EVERY_MS)]);
    if (end) return end;
    if (!(await ctx.runQuery(internal.jobs.goesOn, attempt))) stop.abort();
  }
}

/** Ends a job, with the reason if it failed, and starts the next of its kind. */
export async function endJob(ctx: MutationCtx, job: Doc<"jobs">, problem?: string) {
  await ctx.db.patch(job._id, { status: problem ? "failed" : "done", problem });
  if (problem && job.task.kind === "read_page") await markPage(ctx, sure(job.source), job.task.page);
  await startNext(ctx, job.task.kind);
}

/** Ends a job that got no answer and isn't tried again by itself, with all that is known of why. */
export async function failJob(ctx: MutationCtx, job: Doc<"jobs">, problem: Problem) {
  await ctx.db.patch(job._id, { waitsFor: problem });
  await endJob(ctx, job, problem.message);
}

/** Lets go of a scan that takes long, before Convex ends the action. The next try goes on from the pages that are done. */
export async function requeueJob(ctx: MutationCtx, job: Doc<"jobs">) {
  await ctx.db.patch(job._id, { status: "waiting" });
  await startNext(ctx, job.task.kind);
}

/**
 * Has the next try go on from a page of a long Chapter, unless the whole book should wait. What came before it is
 * done for good.
 */
export async function goOnFrom(ctx: MutationCtx, job: Doc<"jobs">, fromPage: number, nearLimit?: Problem) {
  await ctx.db.patch(job._id, { status: "waiting", fromPage, broken: undefined });
  if (nearLimit) await pauseBook(ctx, nearLimit);
  await startNext(ctx, job.task.kind);
}

/** Has a page read once more that was read badly, or gives it up if that was the second time. */
export async function endMisread(ctx: MutationCtx, job: Doc<"jobs">) {
  if (job.misread) return await endJob(ctx, job, "The page was read badly twice.");
  await ctx.db.patch(job._id, { status: "waiting", misread: true });
  await startNext(ctx, job.task.kind);
}

/** Moves a page to the front, if it still waits to be read. */
export async function readFirst(ctx: MutationCtx, source: Id<"sources">, page: number) {
  const job = await pageJob(ctx, source, page);
  if (isWaiting(job)) await ctx.db.patch(sure(job)._id, { openedAt: Date.now() });
}

/** Whether a job is still to begin, or to begin again. */
export function isWaiting(job: Doc<"jobs"> | null) {
  return job?.status === "waiting" || job?.status === "paused";
}

/** Whether a job is done, or was given up. */
export function isOver({ status }: Doc<"jobs">) {
  return status === "done" || status === "failed";
}

/** If the Learner has only LiteParse's text of this page, they are told so. Text from an earlier reading is still good. */
async function markPage(ctx: MutationCtx, source: Id<"sources">, n: number) {
  const page = await ctx.db
    .query("pages")
    .withIndex("by_source", (q) => q.eq("source", source).eq("n", n))
    .unique();
  const { _id, vision } = sure(page);
  if (!vision) await ctx.db.patch(_id, { status: "may_have_errors" });
}

/**
 * Forgets the first replies kept for a Project's Chapters. Once a Chapter has
 * changed the map, they fit neither its Concepts nor its links any more. Neither does
 * what a Chapter that is looked through again has found so far, so that starts over.
 */
export async function forgetFirstReplies(ctx: MutationCtx, project: Id<"projects">) {
  for (const status of ["waiting", "running", "paused", "failed"] as const) {
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", status).eq("task.kind", "find_concepts"))
      .take(MAX_UNFINISHED);
    for (const job of jobs) {
      if (job.project !== project) continue;
      if (job.found) await ctx.db.patch(job._id, { firstReply: undefined, found: undefined, fromPage: undefined });
      else if (job.firstReply) await ctx.db.patch(job._id, { firstReply: undefined });
    }
  }
}

/** Ends a reading, with the reason if the Source can't be read. */
export async function endReading(ctx: MutationCtx, job: Doc<"jobs">, problem?: string) {
  const { owner, project } = job;
  const source = sure(job.source);
  await ctx.db.patch(source, { status: problem ? "failed" : "ready", problem });
  await endJob(ctx, job, problem);
  if (!problem) await addJob(ctx, { owner, project, source }, { kind: "find_chapters" });
}

/**
 * Puts a job off that got no reply, or ends it if too many tries came to nothing. With the allowance nearly used up,
 * one for the whole book alone waits for that.
 */
export async function putOff(ctx: MutationCtx, job: Doc<"jobs">, { problem, broken }: NoReply, nearLimit?: Problem) {
  // Each try costs the Learner something, so there is an end to them.
  if (broken && (await breaksForGood(ctx, job))) {
    if (nearLimit) await pauseBook(ctx, nearLimit);
    await endJob(ctx, job, problem.message);
  } else await pauseJob(ctx, job, nearLimit && !isStarted(job) ? nearLimit : problem);
}

/** Counts an attempt that came to nothing, and says if it was one too many. */
async function breaksForGood(ctx: MutationCtx, job: Doc<"jobs">) {
  const broken = (job.broken ?? 0) + 1;
  await ctx.db.patch(job._id, { broken });
  return broken >= MAX_BROKEN;
}

/**
 * Puts a job off until a model may be able to answer. The next one gets its turn,
 * unless it is a page or a Chapter for the whole book: those all wait for the same model.
 */
async function pauseJob(ctx: MutationCtx, job: Doc<"jobs">, problem: Problem) {
  const pause = Math.min(FIRST_PAUSE_MS * 4 ** Math.max(0, job.attempts - 1), LONGEST_PAUSE_MS);
  const now = Date.now();
  // The time a model gives may have just passed without its answering.
  const until = problem.until && problem.until > now ? problem.until : now + pause;
  await ctx.db.patch(job._id, { status: "paused", waitsFor: problem });
  await ctx.scheduler.runAt(until, internal.jobs.resume, { job: job._id, attempt: job.attempts });
  await startNext(ctx, job.task.kind);
}

/**
 * Puts off a page that got no answer. That counts against the page only if others
 * have got one since it first failed. Otherwise no page can be read for now.
 */
export async function putPageOff(ctx: MutationCtx, job: Doc<"jobs">, problem: Problem) {
  await putOff(ctx, job, { problem, broken: job.othersAnswered === true && !isExplained(problem) });
}

/** Notes that a page got an answer, for those that got none. */
export async function pageAnswered(ctx: MutationCtx) {
  for (const { _id } of await unexplained(ctx)) await ctx.db.patch(_id, { othersAnswered: true });
}

/** The pages that got no answer, for a reason that may be their own. */
async function unexplained(ctx: QueryCtx) {
  const paused = await ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", "paused").eq("task.kind", "read_page"))
    .take(PAGES_AT_ONCE);
  return paused.filter(({ waitsFor }) => !isExplained(sure(waitsFor)));
}

/** Whether a problem is known to be the same for every request: the allowance, or signing in. */
function isExplained({ until, command }: Problem) {
  return until !== undefined || command !== undefined;
}

/** Why no page is being read, if one was put off. It holds for the pages of every Source. */
export async function whyPagesWait(ctx: QueryCtx) {
  return problemOf(await firstWith(ctx, "paused", "read_page"));
}

/** Stops reading pages for now, by putting off the one that is next. */
export async function pausePages(ctx: MutationCtx, problem: Problem) {
  const [next] = await nextWaiting(ctx, "read_page", 1);
  if (next && !(await firstWith(ctx, "paused", "read_page"))) await pauseJob(ctx, next, problem);
}

/** Stops finding the Concepts of whole books for now, by putting off the Chapter that is next. Those that the Learner started go on. */
export async function pauseBook(ctx: MutationCtx, problem: Problem) {
  const next = await nextChapter(ctx);
  if (next && !isStarted(next)) await pauseJob(ctx, next, problem);
}

/** Goes on reading pages if nothing keeps them waiting any more. */
export async function goOnWithPages(ctx: MutationCtx) {
  await startNext(ctx, "read_page");
}

/** Has a job done now that waits for a model, or that failed. What it had so far still counts. */
export async function repeatJob(ctx: MutationCtx, job: Doc<"jobs">) {
  if (job.status === "failed") await ctx.db.patch(job._id, { broken: undefined, problem: undefined });
  await resumeJob(ctx, job);
}

async function resumeJob(ctx: MutationCtx, job: Doc<"jobs">) {
  await ctx.db.patch(job._id, { status: "waiting", waitsFor: undefined });
  await startNext(ctx, job.task.kind);
}

export const resume = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.job);
    // Unless it was resumed before its time.
    if (job?.status === "paused" && job.attempts === args.attempt) await resumeJob(ctx, job);
    return null;
  },
});

/** Resumes the jobs that waited for the Learner to do something, such as sign in. */
export const resumeSignedIn = internalMutation({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    const paused = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "paused"))
      .take(RESUMED_AT_ONCE);
    for (const job of paused) {
      if (job.owner === owner && job.waitsFor?.command) await resumeJob(ctx, job);
    }
    return null;
  },
});

async function startNext(ctx: MutationCtx, kind: Kind) {
  if (kind === "read_page") {
    // On its own, because it looks at a reply that may be changing many times a
    // second. Convex would have to repeat whatever is done together with it.
    await ctx.scheduler.runAfter(0, internal.jobs.startPages, {});
    return;
  }
  const isMapping = MAPPING.includes(kind);
  for (const one of isMapping ? MAPPING : [kind]) if (await firstWith(ctx, "running", one)) return;
  for (const one of isMapping ? MAPPING : [kind]) {
    const next = one === "find_concepts" ? await nextChapter(ctx) : (await nextWaiting(ctx, one, 1))[0];
    if (next) return await startJob(ctx, next);
  }
}

/** The Chapter whose Concepts are found next: the one that the Learner started first, then those for a whole book, unless one waits. */
async function nextChapter(ctx: QueryCtx) {
  const waiting = await ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", "waiting").eq("task.kind", "find_concepts"))
    .take(MAX_UNFINISHED);
  const [first] = waiting.filter(isStarted).toSorted((a, b) => sure(startedAt(a)) - sure(startedAt(b)));
  return first ?? ((await firstWith(ctx, "paused", "find_concepts")) ? undefined : waiting[0]);
}

/** Starts as many pages as may be read at once. The Learner's messages go ahead of them. */
export const startPages = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if ((await firstWith(ctx, "paused", "read_page")) || (await isReplying(ctx))) return null;
    const running = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "running").eq("task.kind", "read_page"))
      .take(PAGES_AT_ONCE);
    for (const job of await nextWaiting(ctx, "read_page", PAGES_AT_ONCE - running.length)) {
      await startJob(ctx, job);
    }
    return null;
  },
});

/** Whether the tutor is writing a reply, in any Thread. */
async function isReplying(ctx: QueryCtx) {
  const reply = await ctx.db
    .query("messages")
    .withIndex("by_writing", (q) => q.gt("writing.attempt", undefined))
    .first();
  return reply !== null;
}

/** Forgets what was done or is to be done with a Source, or only the jobs of these kinds. */
export async function forgetJobs(ctx: MutationCtx, source: Id<"sources">, kinds = ALL_KINDS) {
  for (const kind of kinds) {
    for (const job of await jobsOf(ctx, source, kind)) {
      if (job.status === "running" && job.run) await cancelRun(ctx, job.run);
      await ctx.db.delete(job._id);
    }
  }
  for (const kind of kinds) await startNext(ctx, kind);
}

/** Ends the work that is going on for a deleted Project or a removed Source. What it still has to say is refused. */
export async function stopJobs(ctx: MutationCtx, of: { project: Id<"projects"> } | { source: Id<"sources"> }) {
  for (const job of await runningJobs(ctx)) {
    if ("project" in of ? job.project !== of.project : job.source !== of.source) continue;
    if (job.run) await cancelRun(ctx, job.run);
    await ctx.db.delete(job._id);
  }
}

/**
 * Has the Concepts of a Project's Chapters or its goal looked for anew where a model is at it, because it may match
 * one to a Concept that is gone. The stretches of a long Chapter that are on the map stay.
 */
export async function findConceptsAnew(ctx: MutationCtx, project: Id<"projects">) {
  await forgetFirstReplies(ctx, project);
  for (const job of await runningJobs(ctx)) {
    if (job.project !== project || !MAPPING.includes(job.task.kind)) continue;
    if (job.run) await cancelRun(ctx, job.run);
    await ctx.db.patch(job._id, { status: "waiting" });
  }
  await startNext(ctx, "find_concepts");
}

function runningJobs(ctx: QueryCtx) {
  return ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .take(MAX_UNFINISHED);
}

/** Gives the next job of every kind its turn, once those of a deleted Project or a removed Source are out of the way. */
export async function startOthers(ctx: MutationCtx) {
  for (const kind of ALL_KINDS) await startNext(ctx, kind);
}

/** Takes the running jobs back, so that an action that still runs can save nothing more. */
export async function endTries(ctx: MutationCtx) {
  for (const { _id } of await runningJobs(ctx)) await ctx.db.patch(_id, { status: "waiting" });
}

/** Has the jobs go on whose next step is lost, and gives the others their turn. */
export async function carryOnJobs(ctx: MutationCtx) {
  const withStatus = (status: Doc<"jobs">["status"]) =>
    ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", status)).take(MAX_UNFINISHED);
  for (const { _id: job, attempts: attempt, run } of await withStatus("running")) {
    if (!run || !(await isAlive(ctx, run))) await ctx.scheduler.runAfter(0, internal.jobs.check, { job, attempt });
  }
  for (const { _id: job, attempts: attempt, waitsFor } of await withStatus("paused")) {
    await ctx.scheduler.runAt(Math.max(Date.now(), waitsFor?.until ?? 0), internal.jobs.resume, { job, attempt });
  }
  await startOthers(ctx);
}

async function startJob(ctx: MutationCtx, next: Doc<"jobs">) {
  // It is being deleted with its Project or its Source. The others get their turn right after that.
  if (!(await ctx.db.get(next.project)) || (next.source && !(await ctx.db.get(next.source)))) return;
  const { kind } = next.task;
  const attempt = { job: next._id, attempt: next.attempts + 1 };
  const run = await ctx.scheduler.runAfter(0, actionFor(kind), attempt);
  await ctx.db.patch(next._id, { status: "running", attempts: attempt.attempt, run });
  if (kind === "read_text") {
    // A scan goes on from the pages that are done.
    const anew = next.ocr ? {} : { pageCount: undefined, pagesRead: undefined };
    await ctx.db.patch(sure(next.source), { status: "reading", ...anew });
  }
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.jobs.check, attempt);
}

function actionFor(kind: Kind) {
  switch (kind) {
    case "draft_map":
      return internal.draftMap.run;
    case "add_concept":
      return internal.addOffered.run;
    case "read_text":
      return internal.readText.run;
    case "get_languages":
      return internal.languageFiles.getThenRead;
    case "find_chapters":
      return internal.findChapters.run;
    case "find_concepts":
      return internal.findConcepts.run;
    case "choose_pages":
      return internal.readPages.choose;
    case "choose_book_pages":
      return internal.readPages.chooseInBook;
    case "read_page":
      return internal.readPages.read;
  }
}

function firstWith(ctx: QueryCtx, status: Doc<"jobs">["status"], kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", status).eq("task.kind", kind))
    .first();
}

/** The jobs whose turn it is: those the Learner opened, the last one first, then the oldest. */
async function nextWaiting(ctx: QueryCtx, kind: Kind, count: number) {
  if (count === 0) return [];
  const opened = await ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", "waiting").eq("task.kind", kind).gt("openedAt", undefined))
    .order("desc")
    .take(count);
  const others = await ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", "waiting").eq("task.kind", kind).eq("openedAt", undefined))
    .take(count - opened.length);
  return [...opened, ...others];
}

function isRunning(job: Doc<"jobs">, attempt: number) {
  return job.status === "running" && job.attempts === attempt;
}

/** Whether an action is still to run or running. After a restart it is neither. */
export async function isAlive(ctx: QueryCtx, id: Id<"_scheduled_functions">) {
  const run = await ctx.db.system.get(id);
  return run?.state.kind === "pending" || run?.state.kind === "inProgress";
}

/** Keeps an action from starting. One that runs already goes on until it finds out that its try is over. */
export async function cancelRun(ctx: MutationCtx, id: Id<"_scheduled_functions">) {
  if (await isAlive(ctx, id)) await ctx.scheduler.cancel(id);
}

/**
 * Looks in on a running job until it ends, and starts it again if its action is
 * gone. Convex keeps this appointment through a restart.
 */
export const check = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.job);
    if (!job || !isRunning(job, args.attempt)) return null;

    if (job.run && (await isAlive(ctx, job.run))) {
      await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.jobs.check, args);
      return null;
    }

    const problem = `The app tried ${MAX_BROKEN} times and stopped partway each time.`;
    if (!(await breaksForGood(ctx, job))) {
      await ctx.db.patch(job._id, { status: "waiting" });
      await startNext(ctx, job.task.kind);
    } else if (job.task.kind !== "read_text") {
      await endJob(ctx, job, problem);
    } else if (await clearSomeText(ctx, sure(job.source))) {
      // Half a book must not turn up in a search.
      await ctx.scheduler.runAfter(0, internal.jobs.check, args);
    } else {
      await endReading(ctx, job, problem);
    }
    return null;
  },
});
