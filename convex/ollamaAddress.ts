/** Where the Learner's Ollama is, and how much context its models get. */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { resumeOn } from "./jobs";
import { DEFAULT_CONTEXT } from "./model";
import { addressIn, checkOllama, isBesideTheApp, ollamaAddressFor } from "./ollama";
import { requireOwner } from "./owner";
import { changeSettings, settingsOf } from "./settings";

// With less, not even the tutor's instructions and a page or two fit.
const LEAST_CONTEXT = 8192;
const MOST_CONTEXT = 1_048_576;

export const get = query({
  args: {},
  // The address is the one that the Learner entered. It goes before an Ollama that runs beside the app.
  returns: v.object({ address: v.optional(v.string()), isBeside: v.boolean(), context: v.number() }),
  handler: async (ctx) => {
    const { address, context = DEFAULT_CONTEXT } = (await settingsOf(ctx.db, await requireOwner(ctx)))?.ollama ?? {};
    return { address, isBeside: isBesideTheApp(), context };
  },
});

/** Takes an address if an Ollama answers there. Otherwise the one before it stays. */
export const save = action({
  args: { address: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const address = addressIn(args.address);
    if (!address) throw new ConvexError({ code: "NO_ADDRESS", message: "This isn't an address of Ollama. One looks like host.docker.internal:11434." });
    await checkOllama(address);
    await ctx.runMutation(internal.ollamaAddress.note, { owner, address });
    return null;
  },
});

export const note = internalMutation({
  args: { owner: v.string(), address: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner, address }) => {
    await change(ctx, owner, { address });
    await resumeOn(ctx, owner, "ollama");
    return null;
  },
});

async function change(ctx: MutationCtx, owner: string, changed: { address?: string | undefined; context?: number }) {
  await changeSettings(ctx, owner, { ollama: { ...(await settingsOf(ctx.db, owner))?.ollama, ...changed } });
}

/** Forgets the address. Unless an Ollama runs beside the app, jobs that a model there does wait from then on. */
export const remove = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    await change(ctx, owner, { address: undefined });
    // That one may have what this one didn't.
    if (isBesideTheApp()) await resumeOn(ctx, owner, "ollama");
    return null;
  },
});

/** Sets how much context each model gets, in tokens, if it takes that much. */
export const setContext = mutation({
  args: { context: v.number() },
  returns: v.null(),
  handler: async (ctx, { context }) => {
    const owner = await requireOwner(ctx);
    if (!Number.isInteger(context) || context < LEAST_CONTEXT || context > MOST_CONTEXT) {
      const [least, most] = [LEAST_CONTEXT, MOST_CONTEXT].map((n) => n.toLocaleString("en"));
      throw new ConvexError({ code: "NO_CONTEXT", message: `The context can be from ${least} to ${most} tokens.` });
    }
    await change(ctx, owner, { context });
    // What didn't fit may fit now.
    await resumeOn(ctx, owner, "ollama");
    return null;
  },
});

/** Where to ask, if that is known. */
export const current = internalQuery({
  args: { owner: v.string() },
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { owner }) => ollamaAddressFor(await settingsOf(ctx.db, owner)) ?? null,
});

/** Has the work go on that waited for Ollama to be there, because it is. */
export const isThere = internalMutation({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    await resumeOn(ctx, owner, "ollama", ({ ofKey }) => ofKey === true);
    return null;
  },
});
