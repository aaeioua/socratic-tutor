/**
 * The Learner's key for OpenRouter. It is a variable of Convex's environment and nowhere else: a Backup holds the
 * tables, and never has it. Only the app's container can set a variable, so it is asked to.
 */
import { ConvexError, v } from "convex/values";
import { sure } from "./checks";
import { internal } from "./_generated/api";
import { action, internalMutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { resumeOnOpenRouter } from "./jobs";
import type { Problem } from "./model";
import { checkKey, NO_KEY, openRouterKey } from "./openRouter";
import { requireOwner } from "./owner";
import { changeSettings, settingsOf } from "./settings";

const LONGEST_SAVE_MS = 30_000;

/** What the page may know of the key. */
export const get = query({
  args: {},
  returns: v.object({
    lastFour: v.optional(v.string()),
    // Whether it had a spending limit when it was entered, if that is known.
    hasCap: v.optional(v.boolean()),
    // There was one, but not in this install.
    isMissing: v.boolean(),
  }),
  handler: async (ctx) => {
    const noted = (await settingsOf(ctx.db, await requireOwner(ctx)))?.openRouterKey;
    const key = openRouterKey();
    return key ? { lastFour: key.slice(-4), hasCap: noted?.hasCap, isMissing: false } : { isMissing: noted !== undefined };
  },
});

/** Takes a key if OpenRouter knows it. Otherwise the one before it stays. */
export const save = action({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const key = args.key.trim();
    const { hasCap } = await checkKey(key);
    await change({ method: "PUT", body: key });
    await ctx.runMutation(internal.openRouterKey.note, { owner, noted: { hasCap } });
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

/** Notes that there is a key now, or that there is none, and has the work go on that waited for it. */
export const note = internalMutation({
  args: { owner: v.string(), noted: v.optional(v.object({ hasCap: v.boolean() })) },
  returns: v.null(),
  handler: async (ctx, { owner, noted }) => {
    await changeSettings(ctx, owner, { openRouterKey: noted });
    if (noted) await resumeOnOpenRouter(ctx, owner);
    return null;
  },
});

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
