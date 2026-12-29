import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { isTaught } from "./bookList";
import { sure } from "./checks";
import { aheadIn } from "./comesNext";
import { conceptOnMap } from "./concepts";
import { deleteThread } from "./deletion";
import { logOn, partShown, partsShown, standingOn } from "./learnerModel";
import { checkedText, sendMessage } from "./messages";
import { requireConcept, requireOwner, requireProject, requireThread } from "./owner";
import { takePhotos } from "./photos";
import { checkedName } from "./projects";
import { progressOf } from "./reviewPlace";
import schema from "./schema";
import { leadForNew } from "./teachingSettings";

const MAX_TITLE_LENGTH = 60;
const MAX_LISTED = 1000;

const { lead } = schema.tables.threads.validator.fields;
const { name } = schema.tables.concepts.validator.fields;
const { title } = schema.tables.chapters.validator.fields;
const named = v.object({ _id: v.id("concepts"), name });

/** Begins a Thread with the Learner's first message and returns its ID. */
export const start = mutation({
  args: { project: v.id("projects"), text: v.string(), photos: v.optional(v.array(v.id("unsentPhotos"))) },
  returns: v.id("threads"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const text = checkedText(args.text);
    await requireProject(ctx, owner, args.project);
    const thread = await ctx.db.insert("threads", {
      owner,
      project: args.project,
      title: titleFrom(text),
      lead: await leadForNew(ctx, { owner, project: args.project }),
      usedAt: Date.now(),
    });
    await sendMessage(ctx, sure(await ctx.db.get(thread)), { text, photos: await takePhotos(ctx, owner, args.photos) });
    return thread;
  },
});

/** A Project's Threads, the last one the Learner wrote in first. After them its Reviews, the last one begun first. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(v.object({ _id: v.id("threads"), title: v.string(), isReview: v.optional(v.literal(true)) })),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, args.project);
    const threads = await ctx.db
      .query("threads")
      .withIndex("by_project", (q) => q.eq("project", args.project))
      .order("desc")
      .take(MAX_LISTED);
    const reviews = threads.filter(({ review }) => review).toSorted((a, b) => b._creationTime - a._creationTime);
    return [...threads.filter(({ review }) => !review), ...reviews].map(({ _id, title, review }) => ({
      _id,
      title,
      isReview: review && (true as const),
    }));
  },
});

/**
 * Has a Concept taught, from the Learner's next message on in this Thread, or in a
 * new one if none is given or it is a Review, which keeps to its own Concepts.
 * Returns the Thread. Choosing the one that is being taught takes back an earlier choice.
 */
export const workOn = mutation({
  args: { concept: v.id("concepts"), thread: v.optional(v.id("threads")) },
  returns: v.id("threads"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const concept = await requireConcept(ctx, owner, args.concept);
    const { _id: chosen, project, name } = concept;
    if (!isTaught(concept)) {
      throw new ConvexError({ code: "NOT_READY", message: "This Concept can't be taught yet." });
    }
    const thread = args.thread && (await requireThread(ctx, owner, args.thread));
    if (!thread || thread.review) {
      const lead = await leadForNew(ctx, { owner, project });
      return await ctx.db.insert("threads", { owner, project, title: name, lead, chosen, usedAt: Date.now() });
    }
    if (thread.project !== project) {
      throw new ConvexError({ code: "OTHER_PROJECT", message: "This Concept is in another Project." });
    }
    // Kept even if it is the one being taught, because a reply being written may go on to another.
    await ctx.db.patch(thread._id, { chosen });
    return thread._id;
  },
});

/**
 * Who leads in a Thread, whether a question of the tutor's is open, and the Concept
 * being taught. Until there is one, the Chapter it was started from if it was, and the
 * Concept to begin with once that is known. It is known for a Thread that was started from a goal too.
 */
export const get = query({
  args: { thread: v.id("threads") },
  returns: v.object({
    lead,
    // How far it has got, if it is a Review: the number of the question it is on, and of how many.
    review: v.optional(v.object({ n: v.number(), of: v.number(), isDone: v.boolean() })),
    isAsking: v.boolean(),
    concept: v.optional(v.object({ _id: v.id("concepts"), name, parts: v.array(partShown) })),
    // The one that the Learner's next message begins, because they chose it.
    chosen: v.optional(named),
    chapter: v.optional(title),
    offer: v.optional(named),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, args.thread);
    const { lead, openQuestion } = thread;
    const concept = await conceptOnMap(ctx, thread.concept);
    const chosen = thread.chosen === thread.concept ? null : await conceptOnMap(ctx, thread.chosen);
    const chapter = concept || !thread.chapter ? null : await ctx.db.get(thread.chapter);
    const isStart = chapter !== null || (!concept && thread.draft !== undefined);
    const offer = isStart && !chosen ? (await aheadIn(ctx, thread)).next : undefined;
    return {
      lead,
      review: progressOf(thread),
      // The next message drops it if they chose another Concept, deleted this one, or removed the Part that it is on.
      isAsking: !chosen && concept?.parts.some(({ id }) => id === openQuestion?.part) === true,
      chosen: chosen ? { _id: chosen._id, name: chosen.name } : undefined,
      chapter: chapter?.title,
      offer: offer && { _id: offer._id, name: offer.name },
      concept: concept
        ? {
            _id: concept._id,
            name: concept.name,
            parts: partsShown(concept, standingOn(concept, await logOn(ctx, concept))),
          }
        : undefined,
    };
  },
});

/** Changes who leads, from the Learner's next message on. In a Review, that is always the tutor. */
export const setLead = mutation({
  args: { thread: v.id("threads"), lead },
  returns: v.null(),
  handler: async (ctx, { thread, lead }) => {
    const owner = await requireOwner(ctx);
    if ((await requireThread(ctx, owner, thread)).review) {
      throw new ConvexError({ code: "IN_REVIEW", message: "In a Review, the tutor always leads." });
    }
    await ctx.db.patch(thread, { lead });
    return null;
  },
});

export const rename = mutation({
  args: { thread: v.id("threads"), title: v.string() },
  returns: v.null(),
  handler: async (ctx, { thread, title }) => {
    const owner = await requireOwner(ctx);
    await requireThread(ctx, owner, thread);
    await ctx.db.patch(thread, { title: checkedName(title, "Thread") });
    return null;
  },
});

/** Deletes a Thread with its messages and flagged replies. What the log got from it stays. */
export const remove = mutation({
  args: { thread: v.id("threads") },
  returns: v.null(),
  handler: async (ctx, { thread }) => {
    const owner = await requireOwner(ctx);
    await requireThread(ctx, owner, thread);
    await deleteThread(ctx, thread);
    return null;
  },
});

/** The first line of the message, cut at a word if it is long. */
export function titleFrom(text: string) {
  const line = sure(text.split("\n", 1)[0]);
  if (line.length <= MAX_TITLE_LENGTH) return line;
  return `${line.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, "")}…`;
}
