/**
 * The Learner's key for OpenRouter. It is a variable of Convex's environment and nowhere else: a Backup holds the
 * tables, and never has it. Only the app's container can set a variable, so it is asked to.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { sure } from "./checks";
import { internal } from "./_generated/api";
import { action, internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { resumeOn } from "./jobs";
import { hasFreeRoom, isFree } from "./freeModels";
import type { Problem, Which } from "./model";
import { checkKey, COUNTED_AFTER_MS, lookAtKey, NO_KEY, openRouterKey } from "./openRouter";
import { LEARNER, requireOwner } from "./owner";
import { cap, freeDay, keyFound, keyKept, keyUse } from "./schema";
import { changeSettings, settingsOf } from "./settings";
import { monthOf, spentWith } from "./spending";
import { isNearCap } from "./spendingLimit";

const LONGEST_SAVE_MS = 30_000;

/** What the page may know of the key. */
export const get = query({
  args: {},
  returns: v.object({
    lastFour: v.optional(v.string()),
    // Whether it has a spending limit, and how much of it is left, as far as that is known.
    hasCap: v.optional(v.boolean()),
    cap: v.optional(cap),
    // How many requests to free models it has left today.
    free: v.optional(freeDay),
    // There was one, but not in this install.
    isMissing: v.boolean(),
  }),
  handler: async (ctx) => {
    const noted = (await settingsOf(ctx.db, await requireOwner(ctx)))?.openRouterKey;
    const key = openRouterKey();
    return key ? { lastFour: key.slice(-4), hasCap: noted?.hasCap, cap: noted?.cap, free: noted?.free, isMissing: false } : { isMissing: noted !== undefined };
  },
});

/** Takes a key if OpenRouter knows it. Otherwise the one before it stays. */
export const save = action({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const key = args.key.trim();
    const { found, use } = await checkKey(key);
    await change({ method: "PUT", body: key });
    await ctx.runMutation(internal.openRouterKey.note, { owner, found, use });
    return null;
  },
});

export const remove = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    await change({ method: "DELETE" });
    await ctx.runMutation(internal.openRouterKey.note, { owner });
    return null;
  },
});

/** Looks up how much of the key's spending limit and of today's free requests is left, for the page that shows it. */
export const refresh = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await lookAtKey(ctx, await requireOwner(ctx));
    return null;
  },
});

/** The same after a reply, which the Learner doesn't wait for. */
export const look = internalAction({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    // The next reply looks again.
    await lookAtKey(ctx, owner).catch(() => undefined);
    return null;
  },
});

/** Notes what this install's key can do once a Backup is restored, which speaks of the key that there was then, or of none. */
export const lookAnew = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const key = openRouterKey();
    // Without one, what the Backup says tells the Learner that it has to be entered again.
    if (!key) return null;
    const checked = await checkKey(key).catch(() => undefined);
    const isNoted = (await ctx.runQuery(internal.openRouterKey.noted, { owner: LEARNER })) !== null;
    // If OpenRouter can't say, that there is a key is enough for it to be looked at later.
    if (checked || !isNoted) await ctx.runMutation(internal.openRouterKey.note, { owner: LEARNER, ...(checked ?? { found: { hasCap: false } }) });
    return null;
  },
});

/** Has the key looked at once a reply is counted, if it was paid for and there is a spending limit. After a free one it is looked at anyway. */
export async function lookAfterReply(ctx: MutationCtx, owner: string, which: Which) {
  if (which.provider !== "openrouter" || isFree(which) || !(await settingsOf(ctx.db, owner))?.openRouterKey?.hasCap) return;
  await ctx.scheduler.runAfter(COUNTED_AFTER_MS, internal.openRouterKey.look, { owner });
}

/** What was last seen of the key. */
export const noted = internalQuery({
  args: { owner: v.string() },
  returns: v.union(v.null(), keyKept),
  handler: async (ctx, { owner }) => (await settingsOf(ctx.db, owner))?.openRouterKey ?? null,
});

/** Notes what was seen of the key, and has the work go on that waited for it if there is room now. */
export const noteLook = internalMutation({
  args: { owner: v.string(), found: keyFound, use: v.optional(keyUse) },
  returns: v.null(),
  handler: async (ctx, { owner, found, use }) => {
    // The Learner may have removed it meanwhile.
    if (!(await settingsOf(ctx.db, owner))?.openRouterKey) return null;
    const now = Date.now();
    await changeSettings(ctx, owner, { openRouterKey: { ...found, lookedAt: now, outside: await outsideOf(ctx, owner, use) } });
    const hasRoom = { toPay: !found.cap || !isNearCap(found.cap, now), forFree: !found.free || hasFreeRoom(found.free, now) };
    await resumeOn(ctx, owner, "openrouter", ({ ofKey, onlyFree }) => ofKey === true && (onlyFree ? hasRoom.forFree : hasRoom.toPay));
    return null;
  },
});

/** Notes that there is a key now, or that there is none, and has the work go on that waited for it. */
export const note = internalMutation({
  args: { owner: v.string(), found: v.optional(keyFound), use: v.optional(keyUse) },
  returns: v.null(),
  handler: async (ctx, { owner, found, use }) => {
    await changeSettings(ctx, owner, { openRouterKey: found && { ...found, lookedAt: Date.now(), outside: await outsideOf(ctx, owner, use) } });
    if (found) await resumeOn(ctx, owner, "openrouter");
    return null;
  },
});

/** What a key was used for this month that the app didn't ask for. It is worked out when the key is looked at, because OpenRouter's number is of that time. */
async function outsideOf(ctx: QueryCtx, owner: string, use?: Infer<typeof keyUse>) {
  if (!use) return undefined;
  // OpenRouter may not have counted the latest yet.
  return { month: monthOf(Date.now()), charge: Math.max(0, use.thisMonth - (await spentWith(ctx, owner, use.keyMark))) };
}

/** Why OpenRouter can't be asked, as far as that is known without asking it. */
export async function keyProblem(ctx: QueryCtx, owner: string): Promise<Problem | undefined> {
  if (openRouterKey()) return undefined;
  if (!(await settingsOf(ctx.db, owner))?.openRouterKey) return NO_KEY;
  return { message: "A backup never holds a key, so your OpenRouter key has to be entered again. That is in Settings, under Models.", ofKey: true };
}

/** Has the app's container set the variable, or take it away. */
async function change(init: { method: "PUT"; body: string } | { method: "DELETE" }) {
  const response = await fetch(sure(process.env.KEY_URL), {
    ...init,
    headers: { Authorization: `Bearer ${process.env.MODEL_SECRET}` },
    signal: AbortSignal.timeout(LONGEST_SAVE_MS),
  }).catch(() => undefined);
  if (!response?.ok) throw new ConvexError({ code: "NOT_SAVED", message: "The app couldn't save this. Try again." });
}
