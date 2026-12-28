/**
 * Fits the values that an estimate goes by to the Learner's answers in all Projects, and says which are in
 * force. The fit itself is in fit.ts. A refit only changes what later answers do.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { fit, valuesFor } from "./fit";
import type { Values } from "./mastery";
import { requireOwner } from "./owner";
import { counted, fitted } from "./schema";

// How many Concepts need a counted answer for the first fit, and how many more answers each later one takes.
const FIRST_AT = 10;
const AGAIN_AFTER = 25;

const MAX_PROJECTS = 1000;
const READ_AT_ONCE = 500;
// Convex allows 16 MiB, and a record has 1 MiB at most.
const BYTES_AT_ONCE = 8 * 1024 * 1024;

const answers = v.number();
const upTo = v.number();

/** Whether the values are fitted, to how many counted answers and when, or how many more Concepts need one first. */
export const state = action({
  args: {},
  returns: v.union(v.object({ answers, at: v.number() }), v.object({ needs: v.number() })),
  handler: async (ctx): Promise<{ answers: number; at: number } | { needs: number }> => {
    const { last, concepts } = await answersOf(ctx, await requireOwner(ctx));
    return last ? { answers: last.answers, at: last.at } : { needs: Math.max(0, FIRST_AT - concepts.length) };
  },
});

/** Fits them anew if enough answers were given since the last time. */
export const refit = internalAction({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    const { last, concepts } = await answersOf(ctx, owner);
    const all = concepts.flat();
    const isDue = last ? all.filter(({ loggedAt }) => loggedAt > last.upTo).length >= AGAIN_AFTER : concepts.length >= FIRST_AT;
    if (!isDue) return null;
    const upTo = all.reduce((latest, { loggedAt }) => Math.max(latest, loggedAt), 0);
    await ctx.runMutation(internal.fitting.save, { owner, last: last?._id, fitted: fit(concepts), answers: all.length, upTo });
    return null;
  },
});

/** Puts a refit in the log, unless another was made since this `last` one. */
export const save = internalMutation({
  args: { owner: v.string(), last: v.optional(v.id("log")), fitted, answers, upTo },
  returns: v.null(),
  handler: async (ctx, { owner, last, fitted, answers, upTo }) => {
    if ((await lastRefit(ctx, owner))?._id !== last) return null;
    await ctx.db.insert("log", { owner, at: Date.now(), entry: { type: "refit", ...fitted, answers, upTo } });
    return null;
  },
});

/** The values that an answer given at this time and judged by this model is worked out with, if any had been fitted. */
export async function valuesAt(ctx: QueryCtx, owner: string, at: number, model?: string): Promise<Values | undefined> {
  const refit = await lastRefit(ctx, owner, at);
  return refit && valuesFor(refit, model);
}

async function lastRefit(ctx: QueryCtx, owner: string, until = Infinity) {
  const refit = await ctx.db
    .query("log")
    .withIndex("by_owner", (q) => q.eq("owner", owner).eq("entry.type", "refit").lte("at", until))
    .order("desc")
    .first();
  return refit?.entry.type === "refit" ? { ...refit.entry, _id: refit._id, at: refit.at } : undefined;
}

/** The last refit, and the answers to fit to now, with a list for each Concept that has any. */
async function answersOf(ctx: ActionCtx, owner: string) {
  const { last, projects }: Needed = await ctx.runQuery(internal.fitting.neededForFit, { owner });
  const concepts: Infer<typeof counted>[][] = [];
  for (const project of projects) {
    let cursor: string | null = null;
    do {
      const some: Some = await ctx.runQuery(internal.fitting.someOutcomes, { project, cursor });
      concepts.push(...some.concepts);
      cursor = some.next;
    } while (cursor !== null);
  }
  return { last, concepts };
}

const needed = v.object({
  last: v.optional(v.object({ _id: v.id("log"), at: v.number(), answers, upTo })),
  projects: v.array(v.id("projects")),
});
type Needed = Infer<typeof needed>;

/** The last refit, and the Projects whose answers count. */
export const neededForFit = internalQuery({
  args: { owner: v.string() },
  returns: needed,
  handler: async (ctx, { owner }) => {
    const last = await lastRefit(ctx, owner);
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_PROJECTS);
    return {
      last: last && { _id: last._id, at: last.at, answers: last.answers, upTo: last.upTo },
      projects: projects.map(({ _id }) => _id),
    };
  },
});

const some = v.object({ concepts: v.array(v.array(counted)), next: v.union(v.string(), v.null()) });
type Some = Infer<typeof some>;

/** The answers on some of a Project's Concepts. Also on the deleted ones, which say as much about the Learner. */
export const someOutcomes = internalQuery({
  args: { project: v.id("projects"), cursor: v.union(v.string(), v.null()) },
  returns: some,
  handler: async (ctx, { project, cursor }) => {
    // It has been deleted since the count began.
    if (!(await ctx.db.get(project))) return { concepts: [], next: null };
    const { page, isDone, continueCursor } = await ctx.db
      .query("concepts")
      .withIndex("by_project", (q) => q.eq("project", project))
      .paginate({ numItems: READ_AT_ONCE, maximumBytesRead: BYTES_AT_ONCE, cursor });
    // Those of a merged one are with what it is part of now.
    const concepts = page.flatMap(({ merged, outcomes = [] }) => (merged ? [] : outcomes));
    return { concepts, next: isDone ? null : continueCursor };
  },
});
