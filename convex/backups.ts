// What the Learner hears of the Backups that server/backup.ts makes.
import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { LEARNER, requireOwner } from "./owner";

/** Keeps when a Backup failed, or null once one was made. */
export const setFailedAt = internalMutation({
  args: { failedAt: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async ({ db }, { failedAt }) => {
    const settings = await settingsOf(db, LEARNER);
    const backupFailedAt = failedAt ?? undefined;
    if (settings) await db.patch(settings._id, { backupFailedAt });
    else if (failedAt !== null) await db.insert("settings", { owner: LEARNER, backupFailedAt });
    return null;
  },
});

/** When the last Backup failed, or null if none has since the last that was made. */
export const failedAt = query({
  args: {},
  returns: v.union(v.number(), v.null()),
  handler: async (ctx) => {
    const settings = await settingsOf(ctx.db, await requireOwner(ctx));
    return settings?.backupFailedAt ?? null;
  },
});

function settingsOf(db: QueryCtx["db"], owner: string) {
  return db
    .query("settings")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .unique();
}
