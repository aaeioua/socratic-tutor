// What reading a Source's text saves. The reading itself is in readText.ts.
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { clearSomeText } from "./clearText";
import { sure } from "./checks";
import { attempt, endReading, requireAttempt } from "./jobs";
import { passagesIn } from "./passages";
import schema from "./schema";

const { items } = schema.tables.positions.validator.fields;

export const fileFor = internalQuery({
  args: attempt,
  returns: v.id("_storage"),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    return sure(await ctx.db.get(source)).file;
  },
});

/** Takes away some of what an earlier try saved, and says if there may be more. */
export const clear = internalMutation({
  args: attempt,
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    return await clearSomeText(ctx, source);
  },
});

export const savePages = internalMutation({
  args: {
    ...attempt.fields,
    totalPages: v.number(),
    pages: v.array(
      // The pieces of text on the page, in lists that each fit in one record.
      v.object({ n: v.number(), text: v.string(), positions: v.array(items) }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { pages, totalPages, ...args }) => {
    const { owner, project, source } = await requireAttempt(ctx, args);
    for (const { n: page, text, positions } of pages) {
      // `numberPages` puts in the printed numbers, which need the whole book.
      const printed = String(page);
      await ctx.db.insert("pages", { owner, source, n: page, printed, text, status: "waiting" });
      for (const items of positions) {
        await ctx.db.insert("positions", { owner, source, page, items });
      }
      await savePassages(ctx, { owner, project, source, page }, text);
    }
    await ctx.db.patch(source, { pageCount: totalPages, pagesRead: sure(pages.at(-1)).n });
    return null;
  },
});

/** Makes a page's text findable. */
export async function savePassages(
  ctx: MutationCtx,
  ofPage: { owner: string; project: Id<"projects">; source: Id<"sources">; page: number },
  text: string,
) {
  for (const [n, passage] of passagesIn(text).entries()) {
    await ctx.db.insert("passages", { ...ofPage, n, text: passage });
  }
}

/** Puts in the printed numbers of some pages, from the page `first` on. */
export const numberPages = internalMutation({
  args: { ...attempt.fields, first: v.number(), printed: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { first, printed, ...args }) => {
    const { source } = await requireAttempt(ctx, args);
    const pages = ctx.db
      .query("pages")
      .withIndex("by_source", (q) =>
        q.eq("source", source).gte("n", first).lt("n", first + printed.length),
      );
    for await (const { _id, n } of pages) {
      await ctx.db.patch(_id, { printed: sure(printed[n - first]) });
    }
    return null;
  },
});

export const finish = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    await endReading(ctx, await requireAttempt(ctx, args));
    return null;
  },
});

export const refuse = internalMutation({
  args: { ...attempt.fields, problem: v.string() },
  returns: v.null(),
  handler: async (ctx, { problem, ...args }) => {
    await endReading(ctx, await requireAttempt(ctx, args), problem);
    return null;
  },
});
