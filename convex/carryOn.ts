/**
 * What server/opening.ts asks of the work that is going on. Convex's appointments are
 * in no Backup, and must not run while the data is converted, so the app makes them
 * again from the records each time it starts.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { carryOnDeleting } from "./deletion";
import { carryOnJobs, endTries } from "./jobs";
import { modelsInUse } from "./modelSettings";
import { endLostTests, endTests } from "./modelTests";
import { LEARNER } from "./owner";
import { carryOnDropping } from "./photos";
import { carryOnReplies, endWriting } from "./reply";
import { carryOnLooking } from "./spending";

const LOOKED_AT_ONCE = 500;

/** Has everything that isn't finished go on. What does so already isn't disturbed. */
export const start = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await carryOnReplies(ctx);
    await carryOnDeleting(ctx);
    await carryOnJobs(ctx);
    await carryOnDropping(ctx);
    await endLostTests(ctx);
    await carryOnLooking(ctx);
    if ((await modelsInUse(ctx, LEARNER)).some((one) => one.provider === "openrouter")) {
      await ctx.scheduler.runAfter(0, internal.modelSettings.lookAtPrices, { owner: LEARNER });
    }
    return null;
  },
});

/** Calls off everything that is still to run, and has what runs already save nothing more. */
export const halt = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    let cursor: string | null = null;
    do cursor = await ctx.runMutation(internal.carryOn.haltSome, { cursor });
    while (cursor !== null);
    await ctx.runMutation(internal.carryOn.endAll, {});
    return null;
  },
});

export const endAll = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await endTries(ctx);
    await endWriting(ctx);
    await endTests(ctx);
    return null;
  },
});

/** Returns where to go on, or null at the end. */
export const haltSome = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { cursor }): Promise<string | null> => {
    const { page, isDone, continueCursor } = await ctx.db.system
      .query("_scheduled_functions")
      .paginate({ cursor, numItems: LOOKED_AT_ONCE });
    for (const { _id, state } of page) {
      if (state.kind === "pending" || state.kind === "inProgress") await ctx.scheduler.cancel(_id);
    }
    return isDone ? null : continueCursor;
  },
});
