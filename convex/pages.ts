import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import {
  addPages,
  attempt,
  endJob,
  endMisread,
  isOver,
  isToBeRead,
  isWaiting,
  latestJob,
  notOver,
  MAX_PAGES,
  NO_READER,
  pageAnswered,
  pageJob,
  pagesWithJob,
  pausePages,
  problemOf,
  putPageOff,
  readFirst,
  readPagesAgain,
  requireAttempt,
  whyWaiting,
} from "./jobs";
import { isContentsList } from "./bookContents";
import { sure } from "./checks";
import { chaptersOf, requirePages } from "./chapters";
import { headingAt } from "./citations";
import { findQuotesAgain } from "./concepts";
import { piecesWith } from "./highlight";
import type { Attempt } from "./jobs";
import { hasPages } from "./kinds";
import { requireReader } from "./modelSettings";
import { requireOwner, requireSource } from "./owner";
import { bestText } from "./pageReading";
import { placeNamer } from "./placeNames";
import { quoteOf } from "./quote";
import schema, { problem, settingJob } from "./schema";
import { passagesIn } from "./passages";
import { savePassages } from "./sourceText";

// Of one page.
const MAX_PASSAGES = 100;
const MAX_POSITIONS = 20;
// Of one page, from before it was read again.
const MAX_EARLIER = 3;
// On each side of a page that is read. Their words tell its real words from junk.
const PAGES_AROUND = 20;

/** Where a piece of text is on its page. */
const { text: _, ...box } = schema.tables.positions.validator.fields.items.element.fields;

/**
 * The number printed on the page that is `n`th in the file. There is none until
 * the whole book has been read, because the numbers are worked out from all of it.
 */
export const printedOn = query({
  args: { source: v.id("sources"), n: v.number() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { source, n }) => {
    const owner = await requireOwner(ctx);
    if ((await requireSource(ctx, owner, source)).status !== "ready") return null;
    return (await pageOf(ctx, source, n))?.printed ?? null;
  },
});

/** Which page of the file has this printed number: the first, if several do. */
export const find = query({
  args: { source: v.id("sources"), printed: v.string() },
  returns: v.union(v.number(), v.null()),
  handler: async (ctx, { source, printed }) => {
    const owner = await requireOwner(ctx);
    if ((await requireSource(ctx, owner, source)).status !== "ready") return null;
    return (await pageNumbered(ctx, source, printed))?.n ?? null;
  },
});

/** The first page with this printed number. */
export async function pageNumbered(ctx: QueryCtx, source: Id<"sources">, printed: string) {
  const typed = printed.trim();
  // So that "XII" finds xii, and "a-1" finds A-1.
  for (const number of [typed, typed.toLowerCase(), typed.toUpperCase()]) {
    const page = await ctx.db
      .query("pages")
      .withIndex("by_printed", (q) => q.eq("source", source).eq("printed", number))
      .first();
    if (page) return page;
  }
  return null;
}

/**
 * What the Learner should know about a page: that it still waits to be read by
 * the vision model, or that its text may have errors.
 */
export const state = query({
  args: { source: v.id("sources"), n: v.number() },
  returns: v.union(v.literal("waiting"), v.literal("may_have_errors"), v.null()),
  handler: async (ctx, { source, n }) => {
    const owner = await requireOwner(ctx);
    await requireSource(ctx, owner, source);
    if ((await pageOf(ctx, source, n))?.status === "may_have_errors") return "may_have_errors";
    const job = await pageJob(ctx, source, n);
    return isWaiting(job) && (await isToBeRead(ctx, job)) ? "waiting" : null;
  },
});

/**
 * Where the lines with the words of a Citation are on a page, in reading order and
 * in points from its top left corner. If the vision model corrected a misprint in the
 * words, it is their whole paragraph. There are none if the words aren't on the page.
 */
export const highlight = query({
  args: { source: v.id("sources"), n: v.number(), words: v.string() },
  returns: v.array(v.object(box)),
  handler: async (ctx, { source, n, words }) => {
    const owner = await requireOwner(ctx);
    await requireSource(ctx, owner, source);
    const page = await pageOf(ctx, source, n);
    if (!page) return [];
    const lines = piecesWith(words, page, await piecesOn(ctx, source, n));
    return lines.map(({ x, y, width, height }) => ({ x, y, width, height }));
  },
});

/**
 * The best text there is of a page, and how far it can be trusted: read by the vision
 * model, waiting for it, read badly by it, or not meant for it, as far as is known. With
 * the words of a Citation, also the lines around them, unless they aren't on the page, and the heading above them in a text.
 * There is none until the page has been reached.
 */
export const text = query({
  args: { source: v.id("sources"), n: v.number(), words: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({
      book: v.string(),
      printed: v.string(),
      // Of a text, in place of the number.
      heading: v.optional(v.string()),
      text: v.string(),
      state: v.union(v.literal("read"), v.literal("waiting"), v.literal("may_have_errors"), v.literal("unread")),
      cited: v.union(v.null(), v.object({ words: v.string(), quote: v.string() })),
    }),
  ),
  handler: async (ctx, { source, n, words }) => {
    const owner = await requireOwner(ctx);
    const { name: book } = await requireSource(ctx, owner, source);
    const page = await pageOf(ctx, source, n);
    if (!page) return null;
    const { printed, status } = page;
    const job = await pageJob(ctx, source, n);
    const state = status !== "waiting" ? status : (await isToBeRead(ctx, job)) ? ("waiting" as const) : ("unread" as const);
    const cited = words === undefined ? null : quoteOf(words, page);
    const place = await placeNamer(ctx)(page);
    const heading = place && headingAt(page.text, place, words ?? "");
    return { book, printed, heading, text: bestText(page).text, state, cited };
  },
});

/** Has a page that waits to be read go first, because the Learner has opened it. */
export const opened = mutation({
  args: { source: v.id("sources"), n: v.number() },
  returns: v.null(),
  handler: async (ctx, { source, n }) => {
    const owner = await requireOwner(ctx);
    await requireSource(ctx, owner, source);
    await readFirst(ctx, source, n);
    return null;
  },
});

/** How a reading goes that the Learner asked for, or that it was given up after two bad ones, and the text stayed. */
const rereading = v.union(v.literal("waiting"), v.literal("reading"), v.literal("failed"));

function rereadingOf(job: Doc<"jobs"> | null | undefined): (typeof rereading)["type"] | undefined {
  if (job?.task.kind !== "read_page" || job.task.againAt === undefined) return undefined;
  if (isWaiting(job)) return "waiting";
  if (job.status === "running") return "reading";
  return job.status === "failed" ? "failed" : undefined;
}

/**
 * Whether the Learner can have a page read again, or how that goes. Null if they can't: its text isn't
 * there yet, or the vision model is still to read it for the first time.
 */
export const again = query({
  args: { source: v.id("sources"), n: v.number() },
  returns: v.union(v.null(), v.literal("can"), rereading),
  handler: async (ctx, { source, n }) => {
    const owner = await requireOwner(ctx);
    const { status, kind } = await requireSource(ctx, owner, source);
    if (status !== "ready" || !hasPages(kind) || !(await pageOf(ctx, source, n))) return null;
    const job = await pageJob(ctx, source, n);
    return rereadingOf(job) ?? ((await isToBeRead(ctx, job)) ? null : "can");
  },
});

/** Has the vision model read a page before all others, also one that it never read. The text that there is stays until then. */
export const readAgain = mutation({
  args: { source: v.id("sources"), n: v.number(), stronger: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { source, n, stronger }) => {
    const owner = await requireOwner(ctx);
    const { project, status, kind } = await requireSource(ctx, owner, source);
    requirePages(kind);
    await requireReader(ctx, { owner, project }, stronger);
    if (status !== "ready" || !(await pageOf(ctx, source, n))) {
      throw new ConvexError({ code: "NOT_READ", message: "This page's text hasn't been read yet." });
    }
    await readPagesAgain(ctx, { owner, project, source }, [n], { stronger, goFirst: true });
    return null;
  },
});

/**
 * How many pages of a Source's started Chapters the vision model has read, until
 * it is done with all of them, without those that it reads for the whole book. Also why it isn't reading if it can't, and the pages
 * that it couldn't read well.
 */
export const reading = query({
  args: { source: v.id("sources") },
  returns: v.object({
    progress: v.union(
      v.null(),
      // Whether all of them are read because the Learner asked for it.
      v.object({ read: v.number(), of: v.number(), isAgain: v.optional(v.literal(true)) }),
    ),
    problem: v.optional(problem),
    // The job in Settings whose model they wait for, if they wait for one.
    waitsForModelOf: v.optional(settingJob),
    mayHaveErrors: v.array(v.object({ n: v.number(), printed: v.string(), again: v.optional(rereading) })),
  }),
  handler: async (ctx, { source }) => {
    const owner = await requireOwner(ctx);
    await requireSource(ctx, owner, source);
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", "read_page"))
      .take(MAX_PAGES);
    const jobOf = new Map(jobs.map((job) => [job.task.kind === "read_page" ? job.task.page : undefined, job]));
    // What was done before another Chapter was started, or before the Learner had more read again, doesn't count again.
    const own = jobs.filter(({ forBook }) => forBook === undefined);
    const together = Map.groupBy(own, ({ task }) => (task.kind === "read_page" ? (task.againAt ?? task.chapter) : undefined));
    const current = notOver(together);
    const isAgain = current.every(({ task }) => task.kind === "read_page" && task.againAt !== undefined) || undefined;
    const marked = await ctx.db
      .query("pages")
      .withIndex("by_status", (q) => q.eq("source", source).eq("status", "may_have_errors"))
      .take(MAX_PAGES);
    const choice = await latestJob(ctx, source, "choose_pages");
    const waits = await whyWaiting(ctx, "read_page", current);
    const problem = waits.problem ?? problemOf(choice);
    return {
      // Without a model, there is none to wait for.
      progress: current.length > 0 && problem !== NO_READER ? { read: current.filter(isOver).length, of: current.length, isAgain } : null,
      problem,
      waitsForModelOf: waits.job,
      mayHaveErrors: marked.map(({ n, printed }) => ({ n, printed, again: rereadingOf(jobOf.get(n)) })),
    };
  },
});

export function pageOf(ctx: QueryCtx, source: Id<"sources">, n: number) {
  return ctx.db
    .query("pages")
    .withIndex("by_source", (q) => q.eq("source", source).eq("n", n))
    .unique();
}

/** The pieces of text on a page, as LiteParse found them. */
export async function piecesOn(ctx: QueryCtx, source: Id<"sources">, page: number) {
  const positions = await ctx.db
    .query("positions")
    .withIndex("by_source", (q) => q.eq("source", source).eq("page", page))
    .take(MAX_POSITIONS);
  return positions.flatMap(({ items }) => items);
}

/** The pages of the Chapter that a job chooses from. */
export const toChooseFrom = internalQuery({
  args: attempt,
  returns: v.object({ file: v.id("_storage"), firstPage: v.number(), lastPage: v.number() }),
  handler: async (ctx, args) => {
    const { source, task } = await requireAttempt(ctx, args);
    if (task.kind !== "choose_pages") throw new Error("This job doesn't choose pages.");
    const { firstPage, lastPage } = sure(await ctx.db.get(task.chapter));
    return { file: sure(await ctx.db.get(source)).file, firstPage, lastPage };
  },
});

/** Has the chosen pages read, one job for each. */
export const saveChoice = internalMutation({
  args: { ...attempt.fields, pages: v.array(v.number()) },
  returns: v.null(),
  handler: async (ctx, { pages, ...args }) => {
    const job = await requireAttempt(ctx, args);
    if (job.task.kind !== "choose_pages") throw new Error("This job doesn't choose pages.");
    const { owner, project, source, task } = job;
    if (task.again) {
      const { firstPage, lastPage } = sure(await ctx.db.get(task.chapter));
      const before = await pagesWithJob(ctx, source, firstPage, lastPage);
      const all = [...new Set([...pages, ...before])].toSorted((a, b) => a - b);
      await readPagesAgain(ctx, { owner, project, source }, all, task.again);
    } else await addPages(ctx, { owner, project, source }, task.chapter, pages);
    await endJob(ctx, job);
    return null;
  },
});

/** Keeps which pages of the whole book the vision model has to read, until the Learner has it read them. */
export const saveBookChoice = internalMutation({
  args: { ...attempt.fields, pages: v.array(v.number()) },
  returns: v.null(),
  handler: async (ctx, { pages, ...args }) => {
    const job = await requireAttempt(ctx, args);
    await ctx.db.patch(job.source, { pagesToRead: pages.slice(0, MAX_PAGES) });
    await endJob(ctx, job);
    return null;
  },
});

/** The file that a job looks through for the pages that the vision model has to read. */
export const bookToChooseFrom = internalQuery({
  args: attempt,
  returns: v.id("_storage"),
  handler: async (ctx, args) => sure(await ctx.db.get((await requireAttempt(ctx, args)).source)).file,
});

/** A job's page, its lines as LiteParse found them, and the text of the pages around it. */
export const toRead = internalQuery({
  args: attempt,
  returns: v.object({
    file: v.id("_storage"),
    page: v.number(),
    lines: v.array(v.string()),
    around: v.array(v.string()),
    // Whether the Learner wants the model for tutoring.
    stronger: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { source, page, task } = await requirePage(ctx, args);
    const pieces = await piecesOn(ctx, source, page);
    const around = await ctx.db
      .query("pages")
      .withIndex("by_source", (q) =>
        q.eq("source", source).gte("n", page - PAGES_AROUND).lte("n", page + PAGES_AROUND),
      )
      .take(2 * PAGES_AROUND + 1);
    return {
      file: sure(await ctx.db.get(source)).file,
      page,
      lines: pieces.map(({ text }) => text),
      around: around.map(({ text }) => text),
      stronger: task.stronger === true,
    };
  },
});

// Why the pages after this one should wait, if they should.
const nearLimit = v.optional(problem);

/** Keeps the vision model's text of a page, and has a search find it in place of the text before. */
export const save = internalMutation({
  args: { ...attempt.fields, text: v.string(), model: v.string(), nearLimit },
  returns: v.null(),
  handler: async (ctx, { text, model, nearLimit, ...args }) => {
    const job = await requirePage(ctx, args);
    const { owner, project, source, page } = job;
    const before = sure(await pageOf(ctx, source, page));
    const earlier = before.vision && [before.vision.text, ...(before.earlier ?? [])].slice(0, MAX_EARLIER);
    await ctx.db.patch(before._id, { vision: { text, model }, status: "read", earlier });
    const old = await ctx.db
      .query("passages")
      .withIndex("by_source", (q) => q.eq("source", source).eq("page", page))
      .take(MAX_PASSAGES);
    for (const { _id } of old) await ctx.db.delete(_id);
    // One that had none though it has text was left out of the search, as contents lists and indexes are.
    const hadNoText = passagesIn(bestText(before).text).length === 0;
    const isSearched = old.length > 0 || (hadNoText && !(await isLeftOut(ctx, source, page, text)));
    if (isSearched) await savePassages(ctx, { owner, project, source, page }, text);
    await findQuotesAgain(ctx, { project, source }, page);
    await pageAnswered(ctx, job);
    if (nearLimit) await pausePages(ctx, job, nearLimit);
    await endJob(ctx, job);
    return null;
  },
});

/** Whether a page with this text has only answers, an index or the contents list on it. */
async function isLeftOut(ctx: QueryCtx, source: Id<"sources">, page: number, text: string) {
  const all = await chaptersOf(ctx, source);
  const isInFront = page < (all.find(({ kind }) => kind === "chapter")?.firstPage ?? 1);
  if (isInFront && isContentsList(text, all.map(({ title, first }) => ({ title, printed: first })))) return true;
  const parts = all.filter(({ firstPage, lastPage }) => firstPage <= page && page <= lastPage);
  return parts.some(({ kind }) => kind === "answers" || kind === "index") && !parts.some(({ kind }) => kind === "chapter");
}

export const misread = internalMutation({
  args: { ...attempt.fields, nearLimit },
  returns: v.null(),
  handler: async (ctx, { nearLimit, ...args }) => {
    const job = await requirePage(ctx, args);
    await endMisread(ctx, job);
    await pageAnswered(ctx, job);
    if (nearLimit) await pausePages(ctx, job, nearLimit);
    return null;
  },
});

export const putOff = internalMutation({
  args: { ...attempt.fields, problem },
  returns: v.null(),
  handler: async (ctx, { problem, ...args }) => {
    await putPageOff(ctx, await requirePage(ctx, args), problem);
    return null;
  },
});

/** The job of this try, with its page. */
async function requirePage(ctx: QueryCtx, args: Attempt) {
  const job = await requireAttempt(ctx, args);
  if (job.task.kind !== "read_page") throw new Error("This job doesn't read a page.");
  return { ...job, task: job.task, page: job.task.page };
}
