/** The page that a new install opens with, on which the Learner connects a provider. */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { currentAccess } from "./model";
import { chosenIn, modelsOn, saveModels } from "./modelSettings";
import { ollamaAddressFor } from "./ollama";
import { markOf, openRouterKey } from "./openRouter";
import { requireOwner } from "./owner";
import { chosenModels, namedProvider } from "./schema";
import type { NamedProvider } from "./schema";
import { changeSettings, settingsOf } from "./settings";

export const get = query({
  args: {},
  returns: v.object({
    // Null if that depends on Claude, which only `look` can ask.
    shows: v.union(v.boolean(), v.null()),
    picked: v.optional(namedProvider),
    // The provider that the models were filled in for, if it is still connected in the same way.
    filledFor: v.optional(namedProvider),
  }),
  handler: async (ctx): Promise<{ shows: boolean | null; picked?: NamedProvider; filledFor?: NamedProvider }> => {
    const owner = await requireOwner(ctx);
    const firstRun = (await settingsOf(ctx.db, owner))?.firstRun;
    if (firstRun === "over" || (await hasProject(ctx, owner))) return { shows: false };
    if (!firstRun) return { shows: (await isConnected(ctx, owner)) ? false : null };
    const { picked, filled } = firstRun;
    const isSame = filled && filled.connection === (await connectionOf(ctx, owner, filled.provider));
    return { shows: true, picked, filledFor: isSame ? filled.provider : undefined };
  },
});

/** Finds out whether Claude can answer already. If not, the first run begins, and it stays until the Learner ends it. Fails if Claude Code can't say, and then the next visit asks again. */
export const look = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const access = await currentAccess();
    await ctx.runMutation(internal.firstRun.beginUnless, { owner, canAnswer: !(access && "problem" in access) });
    return null;
  },
});

export const beginUnless = internalMutation({
  args: { owner: v.string(), canAnswer: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { owner, canAnswer }) => {
    // Another tab may have been first.
    if (!(await settingsOf(ctx.db, owner))?.firstRun) await changeSettings(ctx, owner, { firstRun: canAnswer ? "over" : {} });
    return null;
  },
});

/** Keeps which provider the Learner picked, for every tab and for when the page is loaded again. */
export const pick = mutation({
  args: { provider: namedProvider },
  returns: v.null(),
  handler: async (ctx, { provider }) => {
    const owner = await requireOwner(ctx);
    const firstRun = (await settingsOf(ctx.db, owner))?.firstRun;
    if (firstRun !== "over") await changeSettings(ctx, owner, { firstRun: { ...firstRun, picked: provider } });
    return null;
  },
});

/** Fills in the models of a provider that was just connected, for all three jobs. */
export const fill = action({
  args: { provider: namedProvider },
  returns: v.null(),
  handler: async (ctx, { provider }) => {
    const owner = await requireOwner(ctx);
    let isSettled = false;
    while (!isSettled) {
      const connection: string | null = await ctx.runQuery(internal.firstRun.connection, { owner, provider });
      const models = await modelsOn(ctx, owner, provider);
      isSettled = await ctx.runMutation(internal.firstRun.saveFilled, { owner, provider, connection: connection ?? undefined, models });
    }
    return null;
  },
});

export const connection = internalQuery({
  args: { owner: v.string(), provider: namedProvider },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { owner, provider }) => (await connectionOf(ctx, owner, provider)) ?? null,
});

/** Returns false if the provider was connected anew meanwhile, so that its models have to be looked up again. */
export const saveFilled = internalMutation({
  args: { owner: v.string(), provider: namedProvider, connection: v.optional(v.string()), models: chosenModels },
  returns: v.boolean(),
  handler: async (ctx, { owner, provider, connection, models }) => {
    const firstRun = (await settingsOf(ctx.db, owner))?.firstRun;
    // The Learner has gone on, or has picked another one.
    if (firstRun === "over" || (firstRun?.picked ?? provider) !== provider) return true;
    if ((await connectionOf(ctx, owner, provider)) !== connection) return false;
    await saveModels(ctx, { owner }, models);
    await changeSettings(ctx, owner, { firstRun: { ...firstRun, filled: { provider, connection } } });
    return true;
  },
});

/** The Learner goes on to their first Project. */
export const finish = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await changeSettings(ctx, await requireOwner(ctx), { firstRun: "over" });
    return null;
  },
});

async function hasProject({ db }: QueryCtx, owner: string) {
  return (await db.query("projects").withIndex("by_owner", (q) => q.eq("owner", owner)).first()) !== null;
}

/** Whether the Learner connected a provider before there was a first run. An Ollama beside the app counts once a model of it is chosen. */
async function isConnected(ctx: QueryCtx, owner: string) {
  const settings = await settingsOf(ctx.db, owner);
  if (openRouterKey() || settings?.ollama?.address) return true;
  return (await chosenIn(ctx, { owner })).tutoring?.provider === "ollama" && ollamaAddressFor(settings) !== undefined;
}

/** What tells one connection to a provider from the next: the mark of the key, or the address. */
async function connectionOf({ db }: QueryCtx, owner: string, provider: NamedProvider) {
  const key = openRouterKey();
  if (provider === "openrouter") return key && markOf(key);
  return provider === "ollama" ? ollamaAddressFor(await settingsOf(db, owner)) : undefined;
}
