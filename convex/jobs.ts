import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { NoReply, Problem } from "./model";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { clearSomeText } from "./clearText";

/**
 * The app's own list of long work, because Convex doesn't repeat an action that
 * a restart cuts short. One job of each kind runs at a time, the oldest first.
 */

const CHECK_EVERY_MS = 3000;
// A file that brings Convex down must not do so for ever.
const MAX_BROKEN = 3;
// A paused job is tried again after this long, then after four times as long each time.
const FIRST_PAUSE_MS = 15_000;
const LONGEST_PAUSE_MS = 6 * 60 * 60_000;
const RESUMED_AT_ONCE = 100;
// Of one kind and status.
const MAX_UNFINISHED = 1000;

/** One try at a job. A try that was given up can't save anything any more. */
export const attempt = v.object({ job: v.id("jobs"), attempt: v.number() });
export type Attempt = Infer<typeof attempt>;

type OfSource = { owner: string; project: Id<"projects">; source: Id<"sources"> };

type Kind = Doc<"jobs">["task"]["kind"];

/** Has something done with a Source when its turn comes. */
export async function addJob(ctx: MutationCtx, ofSource: OfSource, task: Doc<"jobs">["task"]) {
  await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0 });
  await startNext(ctx, task.kind);
}

export function latestJob(ctx: QueryCtx, source: Id<"sources">, kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", kind))
    .order("desc")
    .first();
}

/** The job that finds a Chapter's Concepts, if it was ever started. */
export function conceptsJob(ctx: QueryCtx, chapter: Id<"chapters">) {
  return ctx.db
    .query("jobs")
    .withIndex("by_chapter", (q) => q.eq("task.chapter", chapter))
    .order("desc")
    .first();
}

/** Why a job waits or failed, if it did. */
export function problemOf(job: Doc<"jobs"> | null): Problem | undefined {
  return job?.waitsFor ?? (job?.problem ? { message: job.problem } : undefined);
}

/** The job, or an error if this try is over. */
export async function requireAttempt(ctx: QueryCtx, { job: id, attempt }: Attempt) {
  const job = await ctx.db.get(id);
  if (!job || !isRunning(job, attempt)) throw new Error("Another try has taken this one's place.");
  return job;
}

/** Ends a job, with the reason if it failed, and starts the next of its kind. */
export async function endJob(ctx: MutationCtx, job: Doc<"jobs">, problem?: string) {
  await ctx.db.patch(job._id, { status: problem ? "failed" : "done", problem });
  await startNext(ctx, job.task.kind);
}

/** Has the next try go on from a page of a long Chapter. What came before it is done for good. */
export async function goOnFrom(ctx: MutationCtx, job: Doc<"jobs">, fromPage: number) {
  await ctx.db.patch(job._id, { status: "waiting", fromPage, broken: undefined });
  await startNext(ctx, job.task.kind);
}

/**
 * Forgets the first replies kept for a Project's Chapters. Once a Chapter has
 * changed the map, they fit neither its Concepts nor its links any more.
 */
export async function forgetFirstReplies(ctx: MutationCtx, project: Id<"projects">) {
  for (const status of ["waiting", "running", "paused", "failed"] as const) {
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", status).eq("task.kind", "find_concepts"))
      .take(MAX_UNFINISHED);
    for (const job of jobs) {
      if (job.project === project && job.firstReply) await ctx.db.patch(job._id, { firstReply: undefined });
    }
  }
}

/** Ends a reading, with the reason if the Source can't be read. */
export async function endReading(ctx: MutationCtx, job: Doc<"jobs">, problem?: string) {
  await ctx.db.patch(job.source, { status: problem ? "failed" : "ready", problem });
  await endJob(ctx, job, problem);
  const { owner, project, source } = job;
  if (!problem) await addJob(ctx, { owner, project, source }, { kind: "find_chapters" });
}

/** Puts a job off that got no reply, or ends it if too many tries came to nothing. */
export async function putOff(ctx: MutationCtx, job: Doc<"jobs">, { problem, broken }: NoReply) {
  // Each try costs the Learner something, so there is an end to them.
  if (broken && (await breaksForGood(ctx, job))) await endJob(ctx, job, problem.message);
  else await pauseJob(ctx, job, problem);
}

/** Counts an attempt that came to nothing, and says if it was one too many. */
async function breaksForGood(ctx: MutationCtx, job: Doc<"jobs">) {
  const broken = (job.broken ?? 0) + 1;
  await ctx.db.patch(job._id, { broken });
  return broken >= MAX_BROKEN;
}

/** Puts a job off until a model may be able to answer. The next one gets its turn. */
async function pauseJob(ctx: MutationCtx, job: Doc<"jobs">, problem: Problem) {
  const pause = Math.min(FIRST_PAUSE_MS * 4 ** (job.attempts - 1), LONGEST_PAUSE_MS);
  const now = Date.now();
  // The time a model gives may have just passed without its answering.
  const until = problem.until && problem.until > now ? problem.until : now + pause;
  await ctx.db.patch(job._id, { status: "paused", waitsFor: problem });
  await ctx.scheduler.runAt(until, internal.jobs.resume, { job: job._id, attempt: job.attempts });
  await startNext(ctx, job.task.kind);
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
  const next = await firstWith(ctx, "waiting", kind);
  if (!next || (await firstWith(ctx, "running", kind))) return;

  const attempt = { job: next._id, attempt: next.attempts + 1 };
  const run = await ctx.scheduler.runAfter(0, actionFor(kind), attempt);
  await ctx.db.patch(next._id, { status: "running", attempts: attempt.attempt, run });
  if (kind === "read_text") {
    const reading = { status: "reading" as const, pageCount: undefined, pagesRead: undefined };
    await ctx.db.patch(next.source, reading);
  }
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.jobs.check, attempt);
}

function actionFor(kind: Kind) {
  switch (kind) {
    case "read_text":
      return internal.readText.run;
    case "find_chapters":
      return internal.findChapters.run;
    case "find_concepts":
      return internal.findConcepts.run;
    case "read_page":
      throw new Error("Nothing does this kind of job yet.");
  }
}

function firstWith(ctx: QueryCtx, status: Doc<"jobs">["status"], kind: Kind) {
  return ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", status).eq("task.kind", kind))
    .first();
}

function isRunning(job: Doc<"jobs">, attempt: number) {
  return job.status === "running" && job.attempts === attempt;
}

/** Whether an action is still to run or running. After a restart it is neither. */
export async function isAlive(ctx: QueryCtx, id: Id<"_scheduled_functions">) {
  const run = await ctx.db.system.get(id);
  return run?.state.kind === "pending" || run?.state.kind === "inProgress";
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
    } else if (await clearSomeText(ctx, job.source)) {
      // Half a book must not turn up in a search.
      await ctx.scheduler.runAfter(0, internal.jobs.check, args);
    } else {
      await endReading(ctx, job, problem);
    }
    return null;
  },
});
