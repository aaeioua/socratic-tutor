// What server/backup.ts asks of Convex, and what the Learner hears of it.
import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { LEARNER, requireOwner } from "./owner";

const FILES_AT_ONCE = 200;

/** Some of the stored files, with where to get each. */
export const files = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.object({
    files: v.array(
      v.object({
        _id: v.id("_storage"),
        _creationTime: v.number(),
        sha256: v.string(),
        size: v.number(),
        contentType: v.optional(v.string()),
        url: v.string(),
      }),
    ),
    cursor: v.string(),
    isDone: v.boolean(),
  }),
  handler: async (ctx, { cursor }) => {
    const { page, continueCursor, isDone } = await ctx.db.system
      .query("_storage")
      .paginate({ cursor, numItems: FILES_AT_ONCE });
    const found = await Promise.all(
      page.map(async ({ _id, _creationTime, sha256, size, contentType }) => {
        const url = await ctx.storage.getUrl(_id);
        if (!url) throw new Error(`The stored file ${_id} has no address.`);
        return { _id, _creationTime, sha256, size, contentType, url };
      }),
    );
    return { files: found, cursor: continueCursor, isDone };
  },
});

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
