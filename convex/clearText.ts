import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

const AT_ONCE = 100;

/**
 * Takes away some of the text saved for a Source, and says if there may be more.
 * A whole book is too much for one go.
 */
export async function clearSomeText(ctx: MutationCtx, source: Id<"sources">) {
  const bookPages = await ctx.db
    .query("bookPages")
    .withIndex("by_source", (q) => q.eq("source", source))
    .take(AT_ONCE);
  for (const { _id, file } of bookPages) {
    await ctx.storage.delete(file);
    await ctx.db.delete(_id);
  }
  if (bookPages.length > 0) return true;
  // A search leads from a passage to its page, so that goes last.
  for (const table of ["passages", "positions", "pages"] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex("by_source", (q) => q.eq("source", source))
      .take(AT_ONCE);
    for (const { _id } of rows) await ctx.db.delete(_id);
    if (rows.length > 0) return true;
  }
  return false;
}
