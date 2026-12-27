import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import {
  addPages,
  attempt,
  endJob,
  endMisread,
  isWaiting,
  latestJob,
  pageAnswered,
  pageJob,
  pausePages,
  problemOf,
  putPageOff,
  readFirst,
  requireAttempt,
  whyPagesWait,
} from "./jobs";
import { sure } from "./checks";
import { piecesWith } from "./highlight";
import type { Attempt } from "./jobs";
import { requireOwner, requireSource } from "./owner";
import { bestText } from "./pageReading";
import { quoteOf } from "./quote";
import schema, { problem } from "./schema";
import { savePassages } from "./sourceText";

// Of one Source.
const MAX_PAGES = 5000;
// Of one page.
const MAX_PASSAGES = 100;
const MAX_POSITIONS = 20;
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
    return isWaiting(await pageJob(ctx, source, n)) ? "waiting" : null;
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
 * the words of a Citation, also the lines around them, unless they aren't on the page.
 * There is none until the page has been reached.
 */
export const text = query({
  args: { source: v.id("sources"), n: v.number(), words: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({
      book: v.string(),
      printed: v.string(),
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
    const isToBeRead = job !== null && !isOver(job);
    const state = status !== "waiting" ? status : isToBeRead ? ("waiting" as const) : ("unread" as const);
    const cited = words === undefined ? null : quoteOf(words, page);
    return { book, printed, text: bestText(page).text, state, cited };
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

/**
 * How many pages of a Source's started Chapters the vision model has read, until
 * it is done with all of them, why it isn't reading if it can't, and the pages
 * that it couldn't read well.
 */
export const reading = query({
  args: { source: v.id("sources") },
  returns: v.object({
    progress: v.union(v.null(), v.object({ read: v.number(), of: v.number() })),
    problem: v.optional(problem),
    mayHaveErrors: v.array(v.object({ n: v.number(), printed: v.string() })),
  }),
  handler: async (ctx, { source }) => {
    const owner = await requireOwner(ctx);
    await requireSource(ctx, owner, source);
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_source", (q) => q.eq("source", source).eq("task.kind", "read_page"))
      .take(MAX_PAGES);
    // A Chapter that was done before another was started doesn't count again.
    const byChapter = Map.groupBy(jobs, ({ task }) => (task.kind === "read_page" ? task.chapter : undefined));
    const current = [...byChapter.values()].filter((some) => !some.every(isOver)).flat();
    const marked = await ctx.db
      .query("pages")
      .withIndex("by_status", (q) => q.eq("source", source).eq("status", "may_have_errors"))
      .take(MAX_PAGES);
    const choice = await latestJob(ctx, source, "choose_pages");
    return {
      progress: current.length > 0 ? { read: current.filter(isOver).length, of: current.length } : null,
      problem: (current.length > 0 && (await whyPagesWait(ctx))) || problemOf(choice),
      mayHaveErrors: marked.map(({ n, printed }) => ({ n, printed })),
    };
  },
});

function isOver({ status }: Doc<"jobs">) {
  return status === "done" || status === "failed";
}

export function pageOf(ctx: QueryCtx, source: Id<"sources">, n: number) {
  return ctx.db
    .query("pages")
    .withIndex("by_source", (q) => q.eq("source", source).eq("n", n))
    .unique();
}

/** The pieces of text on a page, as LiteParse found them. */
async function piecesOn(ctx: QueryCtx, source: Id<"sources">, page: number) {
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
    await addPages(ctx, { owner, project, source }, task.chapter, pages);
    await endJob(ctx, job);
    return null;
  },
});

/** A job's page, its lines as LiteParse found them, and the text of the pages around it. */
export const toRead = internalQuery({
  args: attempt,
  returns: v.object({
    file: v.id("_storage"),
    page: v.number(),
    lines: v.array(v.string()),
    around: v.array(v.string()),
  }),
  handler: async (ctx, args) => {
    const { source, page } = await requirePage(ctx, args);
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
    };
  },
});

// Why the pages after this one should wait, if they should.
const nearLimit = v.optional(problem);

/** Keeps the vision model's text of a page, and has a search find it in place of LiteParse's. */
export const save = internalMutation({
  args: { ...attempt.fields, text: v.string(), model: v.string(), nearLimit },
  returns: v.null(),
  handler: async (ctx, { text, model, nearLimit, ...args }) => {
    const job = await requirePage(ctx, args);
    const { owner, project, source, page } = job;
    const { _id } = sure(await pageOf(ctx, source, page));
    await ctx.db.patch(_id, { vision: { text, model }, status: "read" });
    const old = await ctx.db
      .query("passages")
      .withIndex("by_source", (q) => q.eq("source", source).eq("page", page))
      .take(MAX_PASSAGES);
    for (const { _id } of old) await ctx.db.delete(_id);
    // Every page of a Chapter is searched, so none has to be left out here.
    await savePassages(ctx, { owner, project, source, page }, text);
    await pageAnswered(ctx);
    if (nearLimit) await pausePages(ctx, nearLimit);
    await endJob(ctx, job);
    return null;
  },
});

export const misread = internalMutation({
  args: { ...attempt.fields, nearLimit },
  returns: v.null(),
  handler: async (ctx, { nearLimit, ...args }) => {
    const job = await requirePage(ctx, args);
    await endMisread(ctx, job);
    await pageAnswered(ctx);
    if (nearLimit) await pausePages(ctx, nearLimit);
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
  return { ...job, page: job.task.page };
}
