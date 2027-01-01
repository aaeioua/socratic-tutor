import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  addJob,
  againJob,
  attempt,
  choiceJob,
  conceptsJob,
  endJob,
  findingState,
  isOver,
  isStarted,
  latestJob,
  pagesWithJob,
  problemOf,
  putOff,
  readPagesAgain,
  repeatJob,
  requireAttempt,
  startFound,
  FINDING_STATES,
} from "./jobs";
import { sure } from "./checks";
import { hasPages, MOST_BOOK_PAGES } from "./kinds";
import type { SourceKind } from "./kinds";
import { requireReader } from "./modelSettings";
import { requireChapter, requireOwner, requireSource } from "./owner";
import { bestText } from "./pageReading";
import schema, { problem } from "./schema";
import { teachFromStarted } from "./taughtFrom";
import { leadForNew } from "./teachingSettings";

const PAGES_AT_ONCE = 100;
// Of one page.
const MAX_PASSAGES = 100;
const MAX_CHAPTERS = 2000;
const MAX_THREADS = 1000;

const { title, kind, firstPage, lastPage, first, last, sections, length } = schema.tables.chapters.validator.fields;
const { kind: sourceKind } = schema.tables.sources.validator.fields;
const { outcome } = schema.tables.jobs.validator.fields;
const state = v.union(
  v.literal("not_read"),
  v.literal("finding"),
  v.literal("waiting"),
  v.literal("found"),
  v.literal("not_found"),
);
const found = v.array(v.object({ title, kind, firstPage, lastPage, first, last, sections, length }));

/**
 * A Source's Chapters and the other parts of the book, in its order, and how far
 * finding them has got. While it waits, for the reason given, they come from the
 * book's own outline. "not_found" means that it won't be tried again by itself.
 */
export const list = query({
  args: { source: v.id("sources") },
  returns: v.object({
    state,
    problem: v.optional(problem),
    chapters: v.array(
      v.object({
        _id: v.id("chapters"),
        title,
        kind,
        // The numbers printed on its first and last page. A text has no pages.
        first: v.optional(first),
        last: v.optional(last),
        // The one it was started in.
        thread: v.optional(v.id("threads")),
        // Also if that Thread was deleted.
        isStarted: v.boolean(),
        conceptsFound: v.boolean(),
        // How looking for its Concepts again stands, once the Learner has asked for that. When it is done, how many
        // are new, stayed and went.
        again: v.optional(v.object({ state: findingState, problem: v.optional(problem), outcome })),
      }),
    ),
  }),
  handler: async (ctx, { source }) => {
    const owner = await requireOwner(ctx);
    const { project, status, kind: bookKind } = await requireSource(ctx, owner, source);
    if (status !== "ready") return { state: "not_read" as const, chapters: [] };
    const job = await latestJob(ctx, source, "find_chapters");
    const chapters = await chaptersOf(ctx, source);
    const threads = await ctx.db
      .query("threads")
      .withIndex("by_chapter", (q) => q.eq("project", project).gt("chapter", undefined))
      .take(MAX_THREADS);
    const started = await Promise.all(chapters.map(async ({ _id }) => isStarted(await conceptsJob(ctx, _id))));
    const again = await Promise.all(chapters.map(({ _id }) => againJob(ctx, _id)));
    const isPaged = hasPages(bookKind);
    return {
      state: stateOf(job),
      problem: problemOf(job),
      chapters: chapters.map(({ _id, title, kind, first, last, conceptsFound }, i) => {
        const job = again[i];
        const pages = isPaged ? { first, last } : {};
        const thread = threads.find(({ chapter }) => chapter === _id)?._id;
        return { _id, title, kind, ...pages, thread, isStarted: sure(started[i]), conceptsFound, again: job ? { state: FINDING_STATES[job.status], problem: problemOf(job), outcome: job.outcome } : undefined };
      }),
    };
  },
});

function stateOf(job: Doc<"jobs"> | null): (typeof state)["type"] {
  const states = {
    waiting: "finding",
    running: "finding",
    paused: "waiting",
    done: "found",
    failed: "not_found",
  } as const;
  return job ? states[job.status] : "not_found";
}

/** Refuses while a first guess at the Chapters is about to be replaced. */
export async function requireSettled(ctx: QueryCtx, source: Id<"sources">) {
  if (["finding", "waiting"].includes(stateOf(await latestJob(ctx, source, "find_chapters")))) {
    throw new ConvexError({
      code: "STILL_FINDING",
      message: "Wait until the app has found this source's chapters.",
    });
  }
}

/**
 * Opens a Thread on a Chapter, and has its Concepts found and its pages read by
 * the vision model, both at the same time. A Chapter that was started before keeps
 * its Thread, and nothing is done again. Neither are Concepts that were found for the whole book.
 */
export const start = mutation({
  args: { chapter: v.id("chapters") },
  returns: v.id("threads"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id: chapter, source, title, kind } = await requireChapter(ctx, owner, args.chapter);
    const book = await requireSource(ctx, owner, source);
    const { project } = book;
    if (kind !== "chapter") {
      throw new ConvexError({ code: "NOT_A_CHAPTER", message: "Only a chapter can be started." });
    }
    await requireSettled(ctx, source);

    const job = await conceptsJob(ctx, chapter);
    if (!isStarted(job)) {
      if (job) {
        await startFound(ctx, job);
        await teachFromStarted(ctx, { project, source, chapter });
      } else await addJob(ctx, { owner, project, source }, { kind: "find_concepts", chapter });
      // A text is as it was written, so no better reading of it can be had.
      if (hasPages(book.kind)) await addJob(ctx, { owner, project, source }, { kind: "choose_pages", chapter });
    }
    const existing = await ctx.db
      .query("threads")
      .withIndex("by_chapter", (q) => q.eq("project", project).eq("chapter", chapter))
      .first();
    if (existing) return existing._id;
    return await ctx.db.insert("threads", {
      owner,
      project,
      title,
      lead: await leadForNew(ctx, { owner, project }),
      chapter,
      usedAt: Date.now(),
    });
  },
});

/** Refuses to have pages read that a text doesn't have. */
export function requirePages(kind: SourceKind) {
  if (!hasPages(kind)) throw new ConvexError({ code: "NO_PAGES", message: "This source is a text, so it has no pages to read." });
}

/** How many pages `readAgain` has read, or how many at most while the app hasn't chosen them. */
export const toReadAgain = query({
  args: { chapter: v.id("chapters") },
  returns: v.object({ pages: v.number(), isMost: v.boolean() }),
  handler: async (ctx, args) => {
    return await countToReadAgain(ctx, await requireChapter(ctx, await requireOwner(ctx), args.chapter));
  },
});

export async function countToReadAgain(ctx: QueryCtx, { _id, source, firstPage, lastPage }: Doc<"chapters">) {
  if ((await choiceJob(ctx, _id))?.status !== "done") return { pages: lastPage - firstPage + 1, isMost: true };
  return { pages: (await pagesWithJob(ctx, source, firstPage, lastPage)).length, isMost: false };
}

/**
 * Has the vision model read a started Chapter's pages again: those that the app chooses, and any others that
 * were read before. Each page's text stays until its new one is there.
 */
export const readAgain = mutation({
  args: { chapter: v.id("chapters"), stronger: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { stronger, ...args }) => {
    const owner = await requireOwner(ctx);
    const { _id: chapter, source, firstPage, lastPage } = await requireChapter(ctx, owner, args.chapter);
    const { project, kind } = await requireSource(ctx, owner, source);
    requirePages(kind);
    await requireReader(ctx, { owner, project }, stronger);
    if (!isStarted(await conceptsJob(ctx, chapter))) {
      throw new ConvexError({ code: "NOT_STARTED", message: "This chapter hasn't been started." });
    }
    const choice = await choiceJob(ctx, chapter);
    const task = { kind: "choose_pages" as const, chapter, again: { stronger } };
    if (choice?.status === "done") {
      // Every page that was chosen has a job since.
      const pages = await pagesWithJob(ctx, source, firstPage, lastPage);
      await readPagesAgain(ctx, { owner, project, source }, pages, { stronger });
    } else if (choice && !isOver(choice)) await ctx.db.patch(choice._id, { task });
    else await addJob(ctx, { owner, project, source }, task);
    return null;
  },
});

/** Looks for the Chapters now, if that failed, waits, or was never done. */
export const find = mutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, { source: id }) => {
    const owner = await requireOwner(ctx);
    const source = await requireSource(ctx, owner, id);
    if (source.status !== "ready") {
      throw new ConvexError({ code: "NOT_READ", message: "This source hasn't been read yet." });
    }
    const job = await latestJob(ctx, id, "find_chapters");
    if (job?.status === "paused") await repeatJob(ctx, job);
    else if (!job || job.status === "failed") {
      // New Chapters would take the place of the one the Learner is in.
      if (await latestJob(ctx, id, "find_concepts")) {
        throw new ConvexError({
          code: "ALREADY_STARTED",
          message: "The app has looked for concepts in one of these chapters, so they stay as they are.",
        });
      }
      await addJob(ctx, { owner, project: source.project, source: id }, { kind: "find_chapters" });
    }
    return null;
  },
});

export const book = internalQuery({
  args: attempt,
  returns: v.object({ file: v.id("_storage"), kind: sourceKind, name: v.string() }),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    const { file, kind, name } = sure(await ctx.db.get(source));
    return { file, kind, name };
  },
});

/** What the own list of contents of a job's EPUB has, in its order. */
export const listed = internalQuery({
  args: attempt,
  returns: v.array(v.object({ level: v.number(), title: v.string(), pageIndex: v.number() })),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    const pages = await ctx.db
      .query("bookPages")
      .withIndex("by_source", (q) => q.eq("source", source))
      .take(MOST_BOOK_PAGES);
    const entries = pages.flatMap(({ outline }) => outline).toSorted((a, b) => a.n - b.n);
    return entries.map(({ level, title, piece }) => ({ level, title, pageIndex: piece - 1 }));
  },
});

/** Some of the pages from the first to the last, or none if there are no such pages. */
export const somePages = internalQuery({
  args: { ...attempt.fields, first: v.number(), last: v.number() },
  returns: v.array(
    v.object({ n: v.number(), printed: v.string(), text: v.string(), parsed: v.optional(v.string()) }),
  ),
  handler: async (ctx, { first, last, ...args }) => {
    const { source } = await requireAttempt(ctx, args);
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_source", (q) => q.eq("source", source).gte("n", first).lte("n", last))
      .take(PAGES_AT_ONCE);
    return pages.map(({ n, printed, ...page }) => ({ n, printed, ...bestText(page) }));
  },
});

/** Takes away the passages of some pages, so that a search doesn't find them. */
export const leaveOutOfSearch = internalMutation({
  args: { ...attempt.fields, pages: v.array(v.number()) },
  returns: v.null(),
  handler: async (ctx, { pages, ...args }) => {
    const { source } = await requireAttempt(ctx, args);
    for (const page of pages) {
      const passages = await ctx.db
        .query("passages")
        .withIndex("by_source", (q) => q.eq("source", source).eq("page", page))
        .take(MAX_PASSAGES);
      for (const { _id } of passages) await ctx.db.delete(_id);
    }
    return null;
  },
});

export const finish = internalMutation({
  args: { ...attempt.fields, chapters: found },
  returns: v.null(),
  handler: async (ctx, { chapters, ...args }) => {
    const job = await requireAttempt(ctx, args);
    for (const { _id } of await chaptersOf(ctx, job.source)) await ctx.db.delete(_id);
    await save(ctx, job, chapters);
    await endJob(ctx, job);
    return null;
  },
});

/** Saves the Chapters found without a model, until a later try finds better ones. */
export const makeDo = internalMutation({
  args: { ...attempt.fields, chapters: found, problem, broken: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { chapters, problem, broken, ...args }) => {
    const job = await requireAttempt(ctx, args);
    // An earlier try has saved the same ones.
    if ((await chaptersOf(ctx, job.source)).length === 0) await save(ctx, job, chapters);
    await putOff(ctx, job, { problem, broken });
    return null;
  },
});

export function chaptersOf(ctx: QueryCtx, source: Id<"sources">) {
  return ctx.db
    .query("chapters")
    .withIndex("by_source", (q) => q.eq("source", source))
    .take(MAX_CHAPTERS);
}

async function save(
  ctx: MutationCtx,
  { owner, source }: { owner: string; source: Id<"sources"> },
  chapters: (typeof found.type)[number][],
) {
  for (const [n, chapter] of chapters.slice(0, MAX_CHAPTERS).entries()) {
    await ctx.db.insert("chapters", { ...chapter, owner, source, n, conceptsFound: false });
  }
}
