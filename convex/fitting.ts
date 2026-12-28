/**
 * Fits the values that an estimate goes by to the Learner's answers in all Projects, unless they switched that
 * off, and says which are in force. The fit itself is in fit.ts. A refit only changes what later answers do, and
 * so does a choice of the Learner's.
 */
import { compareValues, ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { fit, isWithin, limitsOf, VALUE_NAMES, valuesFor } from "./fit";
import { STARTING } from "./mastery";
import type { Values } from "./mastery";
import { requireOwner } from "./owner";
import { counted, fitted, values } from "./schema";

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

/** Whether fitting is on, the starting values, and the fit that new answers go by if there is one. */
export const inUse = query({
  args: {},
  returns: v.object({
    isOn: v.boolean(),
    starting: values,
    fit: v.optional(v.object({ ...fitted.fields, answers, at: v.number() })),
  }),
  handler: async (ctx) => {
    const { isOn, starting, refit } = await inForce(ctx, await requireOwner(ctx));
    if (!refit) return { isOn, starting };
    const { prior, learn, judges, answers, at } = refit;
    return { isOn, starting, fit: { prior, learn, judges, answers, at } };
  },
});

/** Switches fitting on or off, or sets the starting values. It holds from the next result, in every Project. */
export const change = mutation({
  args: { isOn: v.optional(v.boolean()), starting: v.optional(values) },
  returns: v.null(),
  handler: async (ctx, changed) => {
    const owner = await requireOwner(ctx);
    if (changed.starting) requireWithinLimits(changed.starting);
    const { isOn, starting } = await inForce(ctx, owner);
    const now = { isOn: changed.isOn ?? isOn, starting: changed.starting ?? starting };
    // It would only end the fit that there is.
    if (compareValues(now, { isOn, starting }) === 0) return null;
    await ctx.db.insert("log", { owner, at: Date.now(), entry: { type: "choice", ...now } });
    await ctx.scheduler.runAfter(0, internal.fitting.refit, { owner });
    return null;
  },
});

function requireWithinLimits(starting: Values) {
  const names = (["prior", "learn", "guess", "slip"] as const).filter((name) => !isWithin(name, starting[name]));
  if (names.length === 0) return;
  const reasons = names.map((name) => `${VALUE_NAMES[name]} has to be ${limitsOf(name)}.`);
  throw new ConvexError({ code: "OUT_OF_LIMITS", message: `This isn't saved. ${reasons.join(" ")}` });
}

/** Fits them anew if enough answers were given since the last time, or in all if the Learner has changed their choice since. */
export const refit = internalAction({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    const { isOn, starting, choice, last, concepts } = await answersOf(ctx, owner);
    if (!isOn) return null;
    const all = concepts.flat();
    const isDue = last ? all.filter(({ loggedAt }) => loggedAt > last.upTo).length >= AGAIN_AFTER : concepts.length >= FIRST_AT;
    if (!isDue) return null;
    const upTo = all.reduce((latest, { loggedAt }) => Math.max(latest, loggedAt), 0);
    await ctx.runMutation(internal.fitting.save, {
      owner,
      choice,
      last: last?._id,
      fitted: fit(concepts, starting),
      answers: all.length,
      upTo,
    });
    return null;
  },
});

/** Puts a refit in the log, unless another was made since this `last` one, or the Learner changed their choice since this one. */
export const save = internalMutation({
  args: { owner: v.string(), choice: v.optional(v.id("log")), last: v.optional(v.id("log")), fitted, answers, upTo },
  returns: v.null(),
  handler: async (ctx, { owner, choice, last, fitted, answers, upTo }) => {
    const now = await inForce(ctx, owner);
    if (now.choice !== choice || now.refit?._id !== last) return null;
    await ctx.db.insert("log", { owner, at: Date.now(), entry: { type: "refit", ...fitted, answers, upTo } });
    return null;
  },
});

/** The values that an answer given at this time and judged by this model is worked out with, unless those are the app's own. */
export async function valuesAt(ctx: QueryCtx, owner: string, at: number, model?: string): Promise<Values | undefined> {
  const { starting, choice, refit } = await inForce(ctx, owner, at);
  if (refit) return valuesFor(refit, starting, model);
  return choice && starting;
}

/** The Learner's last choice, and the refit that holds: the last one, if that was made with this choice and not before it. */
async function inForce(ctx: QueryCtx, owner: string, until = Infinity) {
  const choice = await lastOf(ctx, owner, "choice", until);
  const refit = await lastOf(ctx, owner, "refit", until);
  const { isOn, starting } = choice ?? { isOn: true, starting: STARTING };
  const holds = isOn && refit && (!choice || refit._creationTime > choice._creationTime);
  return { isOn, starting, choice: choice?._id, refit: holds ? refit : undefined };
}

type Entry = Doc<"log">["entry"];

async function lastOf<Type extends "choice" | "refit">(ctx: QueryCtx, owner: string, type: Type, until: number) {
  const last = await ctx.db
    .query("log")
    .withIndex("by_owner", (q) => q.eq("owner", owner).eq("entry.type", type).lte("at", until))
    .order("desc")
    .first();
  if (!last || !isA(last.entry, type)) return undefined;
  const { _id, _creationTime, at, entry } = last;
  return { ...entry, _id, _creationTime, at };
}

function isA<Type extends Entry["type"]>(entry: Entry, type: Type): entry is Extract<Entry, { type: Type }> {
  return entry.type === type;
}

/** What a fit goes by, and the answers to fit to now, with a list for each Concept that has any. */
async function answersOf(ctx: ActionCtx, owner: string) {
  const { projects, ...rest }: Needed = await ctx.runQuery(internal.fitting.neededForFit, { owner });
  const concepts: Infer<typeof counted>[][] = [];
  for (const project of projects) {
    let cursor: string | null = null;
    do {
      const some: Some = await ctx.runQuery(internal.fitting.someOutcomes, { project, cursor });
      concepts.push(...some.concepts);
      cursor = some.next;
    } while (cursor !== null);
  }
  return { ...rest, concepts };
}

const needed = v.object({
  isOn: v.boolean(),
  starting: values,
  choice: v.optional(v.id("log")),
  last: v.optional(v.object({ _id: v.id("log"), at: v.number(), answers, upTo })),
  projects: v.array(v.id("projects")),
});
type Needed = Infer<typeof needed>;

/** The Learner's choice, the refit that holds, and the Projects whose answers count. */
export const neededForFit = internalQuery({
  args: { owner: v.string() },
  returns: needed,
  handler: async (ctx, { owner }) => {
    const { isOn, starting, choice, refit: last } = await inForce(ctx, owner);
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .take(MAX_PROJECTS);
    return {
      isOn,
      starting,
      choice,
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
