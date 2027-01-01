/**
 * The two buttons on a Source's page that do a whole book at once: one has every page read that needs the vision
 * model, the other finds every Chapter's Concepts. Both go through the app's list of jobs, in jobs.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf, requirePages, requireSettled } from "./chapters";
import { sure } from "./checks";
import {
  addBookChapters,
  addBookPages,
  addJob,
  bookProgress,
  isOver,
  jobsOf,
  latestJob,
  pagesWithJob,
  problemOf,
  repeatJob,
  stopBook,
} from "./jobs";
import { hasPages } from "./kinds";
import { requireReader } from "./modelSettings";
import { requireOwner, requireSource } from "./owner";
import schema, { problem, settingJob } from "./schema";

const { title } = schema.tables.chapters.validator.fields;

/** How far a button has got. When it can't be stopped, only what was begun is left. */
const progress = v.union(
  v.null(),
  v.object({
    done: v.number(),
    of: v.number(),
    canStop: v.boolean(),
    // Why it waits, if it does.
    problem: v.optional(problem),
    // The job in Settings whose model it waits for, if it waits for one.
    waitsForModelOf: v.optional(settingJob),
    // Only the Learner can have it go on. Otherwise it does so by itself.
    isHeld: v.optional(v.boolean()),
  }),
);

/**
 * What each button still has to do, and how far it has got if it is at it. How many pages are left isn't known until
 * the app has counted them.
 */
export const get = query({
  args: { source: v.id("sources") },
  returns: v.object({
    pages: v.object({
      left: v.optional(v.number()),
      // Why they couldn't be counted.
      problem: v.optional(problem),
      progress,
    }),
    chapters: v.object({
      left: v.number(),
      progress,
      // Those that the button couldn't do. Pressed again, it tries them again.
      failed: v.array(v.object({ _id: v.id("chapters"), title, problem })),
    }),
  }),
  handler: async (ctx, args) => {
    const source = await requireSource(ctx, await requireOwner(ctx), args.source);
    const { _id } = source;
    const chapters = await chaptersLeft(ctx, _id);
    return {
      pages: {
        left: (await pagesLeft(ctx, source))?.length,
        problem: problemOf(await latestJob(ctx, _id, "choose_book_pages")),
        progress: await bookProgress(ctx, _id, "read_page"),
      },
      chapters: {
        left: chapters.length,
        progress: await bookProgress(ctx, _id, "find_concepts"),
        failed: chapters.flatMap(({ _id, title, job }) => {
          const problem = job?.forBook === undefined ? undefined : problemOf(job);
          return problem ? [{ _id, title, problem }] : [];
        }),
      },
    };
  },
});

/** Has the app look through the book for the pages that the vision model has to read, unless it has. It reads none yet. */
export const countPages = mutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { owner, project, _id: source, kind, pagesToRead } = await requireBook(ctx, args.source);
    if (pagesToRead || !hasPages(kind)) return null;
    const job = await latestJob(ctx, source, "choose_book_pages");
    if (!job) await addJob(ctx, { owner, project, source }, { kind: "choose_book_pages" });
    else if (isOver(job)) await repeatJob(ctx, job);
    return null;
  },
});

/** Has the vision model read every page that needs it and that it wasn't given yet. */
export const readPages = mutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const source = await requireBook(ctx, args.source);
    requirePages(source.kind);
    await requireReader(ctx, source, false);
    const pages = await pagesLeft(ctx, source);
    if (!pages) {
      throw new ConvexError({ code: "NOT_COUNTED", message: "The app hasn't counted this book's pages yet." });
    }
    await addBookPages(ctx, { owner: source.owner, project: source.project, source: source._id }, pages);
    return null;
  },
});

/** Finds the Concepts of every Chapter where that wasn't done or begun, or failed. It starts none of them. */
export const findConcepts = mutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { owner, project, _id: source } = await requireBook(ctx, args.source);
    const chapters = (await chaptersLeft(ctx, source)).map(({ _id }) => _id);
    await addBookChapters(ctx, { owner, project, source }, chapters);
    return null;
  },
});

/** Drops what a button hasn't begun. What is done or in progress stays, and so does what the Learner started themselves. */
export const stop = mutation({
  args: { source: v.id("sources"), what: v.union(v.literal("pages"), v.literal("chapters")) },
  returns: v.null(),
  handler: async (ctx, { what, ...args }) => {
    const { _id } = await requireSource(ctx, await requireOwner(ctx), args.source);
    await stopBook(ctx, _id, what === "pages" ? "read_page" : "find_concepts");
    return null;
  },
});

/** A Source that has been read and has its Chapters. */
async function requireBook(ctx: QueryCtx, id: Id<"sources">) {
  const source = await requireSource(ctx, await requireOwner(ctx), id);
  if (source.status !== "ready") {
    throw new ConvexError({ code: "NOT_READ", message: "This source hasn't been read yet." });
  }
  await requireSettled(ctx, id);
  return source;
}

/** The pages that the button would have read, or undefined until they are counted. */
export async function pagesLeft(ctx: QueryCtx, { _id, kind, pagesToRead }: Doc<"sources">) {
  if (!hasPages(kind)) return [];
  if (!pagesToRead) return undefined;
  const given = new Set(await pagesWithJob(ctx, _id, 1, Infinity));
  return pagesToRead.filter((page) => !given.has(page));
}

/** The Chapters whose Concepts the button would have found. */
export async function chaptersLeft(ctx: QueryCtx, source: Id<"sources">) {
  const jobs = (await jobsOf(ctx, source, "find_concepts")).filter(({ task }) => !("again" in task));
  const jobOf = new Map(jobs.map((job) => ["chapter" in job.task ? sure(job.task.chapter) : undefined, job]));
  return (await chaptersOf(ctx, source))
    .filter(({ kind }) => kind === "chapter")
    .map(({ _id, title }) => ({ _id, title, job: jobOf.get(_id) }))
    .filter(({ job }) => !job || job.status === "failed");
}
