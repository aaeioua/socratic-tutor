import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireOwner, requireSource } from "./owner";

/**
 * The number printed on the page that is `n`th in the file. There is none until
 * the whole book has been read, because the numbers are worked out from all of it.
 */
export const printedOn = query({
  args: { source: v.id("sources"), n: v.number() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { source, n }) => {
    const owner = await requireOwner(ctx);
    if ((await requireSource(ctx, owner, source)).status !== "ready") return null;
    const page = await ctx.db
      .query("pages")
      .withIndex("by_source", (q) => q.eq("source", source).eq("n", n))
      .unique();
    return page?.printed ?? null;
  },
});

/** Which page of the file has this printed number: the first, if several do. */
export const find = query({
  args: { source: v.id("sources"), printed: v.string() },
  returns: v.union(v.number(), v.null()),
  handler: async (ctx, { source, printed }) => {
    const owner = await requireOwner(ctx);
    if ((await requireSource(ctx, owner, source)).status !== "ready") return null;
    const typed = printed.trim();
    // So that "XII" finds xii, and "a-1" finds A-1.
    for (const number of [typed, typed.toLowerCase(), typed.toUpperCase()]) {
      const page = await ctx.db
        .query("pages")
        .withIndex("by_printed", (q) => q.eq("source", source).eq("printed", number))
        .first();
      if (page) return page.n;
    }
    return null;
  },
});
