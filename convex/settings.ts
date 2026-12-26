/** What holds for every Project of the Learner. */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { requireOwner } from "./owner";
import { dayIn } from "./reviewDates";

/** Keeps the time zone that the Learner's browser is in. The server's own is UTC. */
export const reportTimeZone = mutation({
  args: { timeZone: v.string() },
  returns: v.null(),
  handler: async (ctx, { timeZone }) => {
    const owner = await requireOwner(ctx);
    const settings = await settingsOf(ctx.db, owner);
    if (settings?.timeZone === timeZone) return null;
    if (!isTimeZone(timeZone)) {
      throw new ConvexError({ code: "NO_TIME_ZONE", message: `"${timeZone}" isn't a time zone that the app knows.` });
    }
    if (settings) await ctx.db.patch(settings._id, { timeZone });
    else await ctx.db.insert("settings", { owner, timeZone });
    // An answer may now have been given on another day.
    await ctx.scheduler.runAfter(0, internal.learnerModel.rebuild, {});
    return null;
  },
});

export function settingsOf(db: QueryCtx["db"], owner: string) {
  return db
    .query("settings")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .unique();
}

/** The Learner's time zone. Until a browser has reported one, days are those of the server. */
export async function timeZoneOf(db: QueryCtx["db"], owner: string) {
  return (await settingsOf(db, owner))?.timeZone ?? "UTC";
}

function isTimeZone(name: string) {
  try {
    dayIn(name);
    return true;
  } catch {
    return false;
  }
}
