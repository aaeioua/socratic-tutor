import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import {
  attempt,
  type Attempt,
  conceptsJob,
  endJob,
  problemOf,
  putOff as putJobOff,
  repeatJob,
  requireAttempt,
} from "./jobs";
import { requireChapter, requireOwner, requireProject, requireThread } from "./owner";
import schema, { problem } from "./schema";

// A whole book has about 130.
const MAX_CONCEPTS = 2000;
const MAX_LINKS = 8000;
// The chance that a Concept is known before any answer, for Bayesian Knowledge Tracing to start from.
const FIRST_ESTIMATE = 0.2;

const { name, can, status, parts } = schema.tables.concepts.validator.fields;
const { title, kind, firstPage, lastPage } = schema.tables.chapters.validator.fields;

/** What a Concept needs that isn't on the map yet: an idea from a section of the book. */
const ahead = v.object({ idea: v.string(), section: v.string() });

/** A Project's Concepts in the order of its books, with what each needs and leads to. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(
    v.object({
      _id: v.id("concepts"),
      // The one it was found in first.
      chapter: v.optional(v.id("chapters")),
      name,
      can,
      status,
      parts,
      needs: v.array(v.id("concepts")),
      needsAhead: v.array(ahead),
      leadsTo: v.array(v.id("concepts")),
    }),
  ),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const links = await ctx.db
      .query("links")
      .withIndex("by_project", (q) => q.eq("project", project))
      .take(MAX_LINKS);
    return (await inBookOrder(ctx, project)).map(({ _id, name, can, status, parts, quotes }) => {
      const needed = links.filter(({ concept }) => concept === _id).map((link) => link.prerequisite);
      return {
        _id,
        chapter: quotes[0]?.chapter,
        name,
        can,
        status,
        parts,
        needs: needed.flatMap((one) => ("concept" in one ? [one.concept] : [])),
        needsAhead: needed.flatMap((one) =>
          "section" in one ? [{ idea: one.idea, section: one.section }] : [],
        ),
        leadsTo: links.flatMap(({ concept, prerequisite }) =>
          "concept" in prerequisite && prerequisite.concept === _id ? [concept] : [],
        ),
      };
    });
  },
});

/** The Concepts of one Chapter are saved in its order, so only the Chapters need sorting. */
async function inBookOrder(ctx: QueryCtx, project: Id<"projects">) {
  const concepts = await conceptsOf(ctx, project);
  const ids = [...new Set(concepts.flatMap(({ quotes }) => quotes[0]?.chapter ?? []))];
  const chapters = await Promise.all(
    ids.map(async (id) => {
      const { source, n } = (await ctx.db.get(id))!;
      return { id, n, added: (await ctx.db.get(source))!._creationTime };
    }),
  );
  const order = chapters.sort((a, b) => a.added - b.added || a.n - b.n).map(({ id }) => id);
  const place = ({ quotes: [first] }: Doc<"concepts">) => (first ? order.indexOf(first.chapter) : Infinity);
  return [...Map.groupBy(concepts, place)].sort(([a], [b]) => a - b).flatMap(([, some]) => some);
}

function conceptsOf(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("concepts")
    .withIndex("by_project", (q) => q.eq("project", project))
    .take(MAX_CONCEPTS);
}

/**
 * How far finding the Concepts has got for a Thread that was started from a
 * Chapter, and how many are new on the map. Null for any other Thread. While it
 * waits, for the reason given, it is tried again by itself. After "not_found" it isn't.
 */
export const progress = query({
  args: { thread: v.id("threads") },
  returns: v.union(
    v.null(),
    v.object({
      state: v.union(
        v.literal("queued"),
        v.literal("finding"),
        v.literal("waiting"),
        v.literal("found"),
        v.literal("not_found"),
      ),
      problem: v.optional(problem),
      chapter: v.id("chapters"),
      source: v.id("sources"),
      firstPage,
      added: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, args.thread);
    const chapter = thread.chapter && (await ctx.db.get(thread.chapter));
    const job = chapter && (await conceptsJob(ctx, chapter._id));
    if (!job) return null;
    const states = {
      waiting: "queued",
      running: "finding",
      paused: "waiting",
      done: "found",
      failed: "not_found",
    } as const;
    const concepts = await conceptsOf(ctx, thread.project);
    return {
      state: states[job.status],
      problem: problemOf(job),
      chapter: chapter._id,
      source: chapter.source,
      firstPage: chapter.firstPage,
      added: concepts.filter(({ quotes }) => quotes[0]?.chapter === chapter._id).length,
    };
  },
});

/** Looks for a started Chapter's Concepts now, if that failed or waits. */
export const find = mutation({
  args: { chapter: v.id("chapters") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id } = await requireChapter(ctx, owner, args.chapter);
    const job = await conceptsJob(ctx, _id);
    if (!job) {
      throw new ConvexError({ code: "NOT_STARTED", message: "This Chapter hasn't been started." });
    }
    if (job.status === "paused" || job.status === "failed") await repeatJob(ctx, job);
    return null;
  },
});

const chapterFields = { _id: v.id("chapters"), title, kind, firstPage, lastPage };

/** What a job needs to know: the Chapter, and the book it is in. */
export const work = internalQuery({
  args: attempt,
  returns: v.object({
    chapter: v.id("chapters"),
    book: v.array(v.object(chapterFields)),
    file: v.id("_storage"),
    pageCount: v.number(),
    firstReply: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const { source: id, firstReply, chapter } = await requireWork(ctx, args);
    const { file, pageCount } = (await ctx.db.get(id))!;
    const book = await chaptersOf(ctx, id);
    return {
      chapter,
      book: book.map(({ _id, title, kind, firstPage, lastPage }) => ({
        _id,
        title,
        kind,
        firstPage,
        lastPage,
      })),
      file,
      pageCount: pageCount!,
      firstReply,
    };
  },
});

/** Keeps the reply to the first request, in case the second one fails. */
export const keepFirstReply = internalMutation({
  args: { ...attempt.fields, firstReply: v.string() },
  returns: v.null(),
  handler: async (ctx, { firstReply, ...args }) => {
    const { _id } = await requireAttempt(ctx, args);
    await ctx.db.patch(_id, { firstReply });
    return null;
  },
});

export const putOff = internalMutation({
  args: { ...attempt.fields, problem, broken: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { problem, broken, ...args }) => {
    await putJobOff(ctx, await requireAttempt(ctx, args), { problem, broken });
    return null;
  },
});

// Concepts are given by their place in the list, because they have no ID yet.
const link = { concept: v.number(), reason: v.string(), quote: v.string() };

/** Puts a Chapter's Concepts on the map, all at once. */
export const finish = internalMutation({
  args: {
    ...attempt.fields,
    concepts: v.array(
      v.object({
        name,
        can,
        parts: v.array(v.string()),
        words: v.string(),
        page: v.optional(v.number()),
        pages: v.array(v.number()),
      }),
    ),
    links: v.array(v.object({ ...link, prerequisite: v.number() })),
    earlier: v.array(v.object({ ...link, chapter: v.id("chapters"), ...ahead.fields })),
  },
  returns: v.null(),
  handler: async (ctx, { concepts, links, earlier, ...args }) => {
    const job = await requireWork(ctx, args);
    const { owner, project, source, chapter } = job;

    const ids: Id<"concepts">[] = [];
    for (const { name, can, parts, words, page, pages } of concepts) {
      const id = await ctx.db.insert("concepts", {
        owner,
        project,
        name,
        can,
        parts: parts.map((text) => ({ id: crypto.randomUUID(), text })),
        quotes: [{ source, chapter, page, words, pages }],
        taughtFrom: source,
        status: "not_started",
        estimate: FIRST_ESTIMATE,
      });
      ids.push(id);
    }

    const add = async (
      { concept, reason, quote }: { concept: number; reason: string; quote: string },
      prerequisite: Doc<"links">["prerequisite"],
    ) => {
      const ends = { concept: ids[concept]!, prerequisite };
      await ctx.db.insert("links", { owner, project, ...ends, reason, quote, addedBy: "app" });
    };
    for (const link of links) await add(link, { concept: ids[link.prerequisite]! });
    for (const { chapter, section, idea, ...link } of earlier) {
      // Which of a started Chapter's Concepts it is can't be told here.
      if (!(await ctx.db.get(chapter))!.conceptsFound) await add(link, { chapter, section, idea });
    }

    await ctx.db.patch(chapter, { conceptsFound: true });
    await ctx.db.patch(job._id, { firstReply: undefined });
    await endJob(ctx, job);
    return null;
  },
});

/** The job of this try, with its Chapter. */
async function requireWork(ctx: QueryCtx, args: Attempt) {
  const job = await requireAttempt(ctx, args);
  if (job.task.kind !== "find_concepts") throw new Error("This job doesn't look for Concepts.");
  return { ...job, chapter: job.task.chapter };
}
