import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "./_generated/server";
import {
  addJob,
  attempt,
  breaksForGood,
  endJob,
  latestJob,
  pauseJob,
  requireAttempt,
  resumeJob,
} from "./jobs";
import { requireOwner, requireSource } from "./owner";
import schema, { problem } from "./schema";

const PAGES_AT_ONCE = 100;
// Of one page.
const MAX_PASSAGES = 100;
const MAX_CHAPTERS = 2000;

const { title, kind, firstPage, lastPage, first, last } = schema.tables.chapters.validator.fields;
const found = v.array(v.object({ title, kind, firstPage, lastPage, first, last }));

/**
 * A Source's Chapters and the other parts of the book, in its order, and how far
 * finding them has got. While it waits, for the reason given, they come from the
 * book's own outline. "not_found" means that it won't be tried again by itself.
 */
export const list = query({
  args: { source: v.id("sources") },
  returns: v.object({
    state: v.union(
      v.literal("not_read"),
      v.literal("finding"),
      v.literal("waiting"),
      v.literal("found"),
      v.literal("not_found"),
    ),
    problem: v.optional(problem),
    chapters: v.array(v.object({ _id: v.id("chapters"), title, kind, first, last })),
  }),
  handler: async (ctx, { source }) => {
    const owner = await requireOwner(ctx);
    if ((await requireSource(ctx, owner, source)).status !== "ready") {
      return { state: "not_read" as const, chapters: [] };
    }
    const job = await latestJob(ctx, source, "find_chapters");
    const chapters = await chaptersOf(ctx, source);
    const states = {
      waiting: "finding",
      running: "finding",
      paused: "waiting",
      done: "found",
      failed: "not_found",
    } as const;
    return {
      state: job ? states[job.status] : "not_found",
      problem: job?.waitsFor ?? (job?.problem ? { message: job.problem } : undefined),
      chapters: chapters.map(({ _id, title, kind, first, last }) => ({ _id, title, kind, first, last })),
    };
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
      throw new ConvexError({ code: "NOT_READ", message: "This Source hasn't been read yet." });
    }
    const job = await latestJob(ctx, id, "find_chapters");
    if (job?.status === "paused") await resumeJob(ctx, job);
    else if (!job || job.status === "failed") {
      await addJob(ctx, { owner, project: source.project, source: id }, "find_chapters");
    }
    return null;
  },
});

export const book = internalQuery({
  args: attempt,
  returns: v.object({ file: v.id("_storage"), name: v.string() }),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    const { file, name } = (await ctx.db.get(source))!;
    return { file, name };
  },
});

/** The next pages after the `after`th, or none after the last. */
export const somePages = internalQuery({
  args: { ...attempt.fields, after: v.number() },
  returns: v.array(v.object({ n: v.number(), printed: v.string(), text: v.string() })),
  handler: async (ctx, { after, ...args }) => {
    const { source } = await requireAttempt(ctx, args);
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_source", (q) => q.eq("source", source).gt("n", after))
      .take(PAGES_AT_ONCE);
    return pages.map(({ n, printed, text }) => ({ n, printed, text }));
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
    // Each try costs the Learner something, so there is an end to them.
    if (broken && (await breaksForGood(ctx, job))) await endJob(ctx, job, problem.message);
    else await pauseJob(ctx, job, problem);
    return null;
  },
});

function chaptersOf(ctx: QueryCtx, source: Id<"sources">) {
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
