/**
 * The Reviews that a Project offers, beginning one, and going on with one that is done. How far one has got is in
 * reviewPlace.ts, what the tutor does in one in policy.ts, and when a Part is Due in
 * reviewDates.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { taughtConcepts } from "./bookList";
import { sure } from "./checks";
import { sendMessage } from "./messages";
import { mergesIn, threadNow } from "./merges";
import { requireOwner, requireProject, requireThread } from "./owner";
import { longestDueFirst, startOfDay, toReview } from "./reviewDates";
import type { Day } from "./reviewDates";
import { leftInReview } from "./reviewPlace";
import type { Item } from "./reviewPlace";
import { NOT_KEPT } from "./turn";

const MOST_ASKED = 5;

/**
 * What the line above a Thread offers: how many questions there are to answer, of the Review
 * that isn't finished if there is one. It never says that there would be more than fit in one.
 */
export const offer = query({
  // The day it is for the Learner, because the page finds out when that changes.
  args: { project: v.id("projects"), today: v.number() },
  returns: v.union(v.null(), v.object({ count: v.number(), unfinished: v.optional(v.literal(true)) })),
  handler: async (ctx, { project, today }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const begun = await unfinishedReview(ctx, project);
    if (begun) return { count: begun.left, unfinished: true as const };
    const count = (await itemsFor(ctx, project, today)).length;
    return count > 0 ? { count } : null;
  },
});

/** Has the tutor begin a Review in a Thread of its own, or goes on with the one that isn't finished. Returns the Thread. */
export const begin = mutation({
  args: { project: v.id("projects"), today: v.number() },
  returns: v.id("threads"),
  handler: async (ctx, { project, today }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const begun = await unfinishedReview(ctx, project);
    if (begun) return begun.thread;
    const items = await itemsFor(ctx, project, today);
    if (!items[0]) throw new ConvexError({ code: "NOTHING_DUE", message: "There is nothing to review now." });
    const thread = await ctx.db.insert("threads", {
      owner,
      project,
      title: titleFor(today),
      lead: "tutor",
      review: { day: today, begunAt: Date.now(), items },
      concept: items[0].concept,
      usedAt: Date.now(),
    });
    await sendMessage(ctx, sure(await ctx.db.get(thread)), { text: "", beginsReview: true });
    return thread;
  },
});

/** Whether a Review that is done can go on. The page isn't told with how many, because the Learner isn't either. */
export const hasMore = query({
  args: { thread: v.id("threads"), today: v.number() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, args.thread);
    if (!thread.reviewDone) return false;
    return (await itemsFor(ctx, thread.project, args.today, await askedIn(ctx, thread))).length > 0;
  },
});

/** Has the tutor go on with a Review that is done, in the same Thread, with up to five more questions. */
export const goOn = mutation({
  args: { thread: v.id("threads"), today: v.number() },
  returns: v.null(),
  handler: async (ctx, { thread: id, today }) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, id);
    if (!thread.review) throw new ConvexError({ code: "NO_REVIEW", message: "This Thread isn't a Review." });
    // It has gone on already, for example in another tab.
    if (!thread.reviewDone) return null;
    const { items } = thread.review;
    const more = await itemsFor(ctx, thread.project, today, await askedIn(ctx, thread));
    if (!more[0]) throw new ConvexError({ code: "NOTHING_DUE", message: "There is nothing more to review now." });
    await ctx.db.patch(id, {
      ...NOT_KEPT,
      review: { day: today, begunAt: Date.now(), items: [...items, ...more] },
      reviewDone: undefined,
      concept: more[0].concept,
      // Its pages may be in the Thread already, but the question is on something else.
      opening: true,
      usedAt: Date.now(),
    });
    await sendMessage(ctx, sure(await ctx.db.get(id)), { text: "", beginsReview: true });
    return null;
  },
});

function titleFor(day: Day) {
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return `Review, ${date.format(startOfDay(day))}`;
}

/**
 * What a Review asks about next: one Part of each Concept, those that were missed first and then the
 * longest Due. It leaves out those that it has asked about, because a missed one comes back at the next visit.
 */
async function itemsFor(ctx: QueryCtx, project: Id<"projects">, today: Day, asked: Item[] = []): Promise<Item[]> {
  const first = (await taughtConcepts(ctx, project)).flatMap(({ _id, reviewDates }) => {
    const date = toReview(reviewDates, today).find(({ part }) => !asked.some((item) => item.concept === _id && item.part === part));
    return date ? [{ concept: _id, date }] : [];
  });
  return first
    .toSorted((a, b) => longestDueFirst(a.date, b.date))
    .slice(0, MOST_ASKED)
    .map(({ concept, date }) => ({ concept, part: date.part }));
}

/** What a Review has asked about, without what it skipped because that was answered in another Thread. */
async function askedIn(ctx: QueryCtx, { _id: thread, project, review }: Doc<"threads">) {
  const { items } = sure(review);
  const { membersOf, partNow } = await mergesIn(ctx, project);
  const isAsked = await Promise.all(
    items.map(async ({ concept, part }) => {
      for (const id of membersOf(concept)) {
        const asked = ctx.db
          .query("messages")
          .withIndex("by_asked", (q) => q.eq("asked.concept", id))
          .filter((q) => q.eq(q.field("thread"), thread));
        for await (const one of asked) if (one.asked?.part && partNow(one.asked.part) === part) return true;
      }
      return false;
    }),
  );
  return items.filter((_, i) => isAsked[i]);
}

/** Of a Project's Reviews that aren't finished, the one begun or gone on with last, with how many of its questions there still are to answer. */
async function unfinishedReview(ctx: QueryCtx, project: Id<"projects">) {
  const unfinished = ctx.db
    .query("threads")
    .withIndex("by_review", (q) => q.eq("project", project).eq("reviewDone", undefined).gt("review.begunAt", undefined))
    .order("desc");
  for await (const review of unfinished) {
    const left = await leftInReview(ctx, await threadNow(ctx, review));
    // The rest may have been answered in other Threads since.
    if (left.length > 0) return { thread: review._id, left: left.length };
  }
  return undefined;
}
