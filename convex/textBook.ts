// What the book panel shows of a Source that is a text. It has no pages, so the Learner scrolls through its Chapters.
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { hasPages, MOST_PIECES } from "./kinds";
import { requireOwner, requireSource } from "./owner";
import schema from "./schema";

const { n, text } = schema.tables.pages.validator.fields;
const { title } = schema.tables.chapters.validator.fields;

/** The Chapters of a text and the headings in them, each with the piece that it begins in. There are none until they have been found. */
export const contents = query({
  args: { source: v.id("sources") },
  returns: v.array(v.object({ title, piece: v.number(), headings: v.array(v.object({ title, piece: v.number() })) })),
  handler: async (ctx, { source }) => {
    await requireText(ctx, source);
    return (await chaptersOf(ctx, source)).map(({ title, firstPage, sections = [] }) => ({
      title,
      piece: firstPage,
      headings: sections.map(({ title, first }) => ({ title, piece: Number(first) })),
    }));
  },
});

/** The pieces of a text from the first to the last, as Markdown. */
export const pieces = query({
  args: { source: v.id("sources"), first: v.number(), last: v.number() },
  returns: v.array(v.object({ n, text })),
  handler: async (ctx, { source, first, last }) => {
    await requireText(ctx, source);
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_source", (q) => q.eq("source", source).gte("n", first).lte("n", last))
      .take(MOST_PIECES);
    return pages.map(({ n, text }) => ({ n, text }));
  },
});

async function requireText(ctx: QueryCtx, id: Id<"sources">) {
  const source = await requireSource(ctx, await requireOwner(ctx), id);
  if (hasPages(source.kind)) throw new ConvexError({ code: "NOT_A_TEXT", message: "This Source is a PDF." });
}
