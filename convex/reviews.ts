/**
 * The Reviews that a Project offers, and beginning one. How far one has got is in
 * reviewPlace.ts, what the tutor does in one in policy.ts, and when a Part is Due in
 * reviewDates.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { taughtConcepts } from "./bookList";
import { sure } from "./checks";
import { sendMessage } from "./messages";
import { requireOwner, requireProject } from "./owner";
import { longestDueFirst, startOfDay, toReview } from "./reviewDates";
import type { Day } from "./reviewDates";
import { leftInReview } from "./reviewPlace";
import type { Item } from "./reviewPlace";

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

function titleFor(day: Day) {
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return `Review, ${date.format(startOfDay(day))}`;
}

/** What a new Review asks about: one Part of each Concept, those that were missed first and then the longest Due. */
async function itemsFor(ctx: QueryCtx, project: Id<"projects">, today: Day): Promise<Item[]> {
  const first = (await taughtConcepts(ctx, project)).flatMap(({ _id, reviewDates }) => {
    const [date] = toReview(reviewDates, today);
    return date ? [{ concept: _id, date }] : [];
  });
  return first
    .toSorted((a, b) => longestDueFirst(a.date, b.date))
    .slice(0, MOST_ASKED)
    .map(({ concept, date }) => ({ concept, part: date.part }));
}

/** The last Review in a Project, if it isn't finished, with how many of its questions there still are to answer. */
async function unfinishedReview(ctx: QueryCtx, project: Id<"projects">) {
  const last = await ctx.db
    .query("threads")
    .withIndex("by_review", (q) => q.eq("project", project).gt("review.begunAt", undefined))
    .order("desc")
    .first();
  if (!last?.review || last.reviewDone) return undefined;
  const left = await leftInReview(ctx, last);
  // The rest may have been answered in other Threads since.
  return left.length > 0 ? { thread: last._id, left: left.length } : undefined;
}
