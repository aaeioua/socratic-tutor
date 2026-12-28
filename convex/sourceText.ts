// What reading a Source's text saves. The reading itself is in readText.ts.
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { clearSomeText } from "./clearText";
import { sure } from "./checks";
import { attempt, endReading, requeueJob, requireAttempt } from "./jobs";
import { hasPages } from "./kinds";
import { ENGLISH } from "./languages";
import { passagesIn } from "./passages";
import schema from "./schema";
import { shortName } from "./shortName";

const { items } = schema.tables.positions.validator.fields;

const { kind, scan, pageCount } = schema.tables.sources.validator.fields;
const { first, last, file, outline } = schema.tables.bookPages.validator.fields;
const { heading } = schema.tables.pages.validator.fields;
const { ocr } = schema.tables.jobs.validator.fields;

/** A job's file and its kind, and if it is known to be a scan, its languages and how far OCR has got with its pages. */
export const toRead = internalQuery({
  args: attempt,
  returns: v.object({ file: v.id("_storage"), kind, scan, ocr, pageCount }),
  handler: async (ctx, args) => {
    const { source, ocr } = await requireAttempt(ctx, args);
    const { file, kind, scan, pageCount } = sure(await ctx.db.get(source));
    return { file, kind, scan, ocr, pageCount };
  },
});

/** Notes that a job's Source is a scan, to be read in English until the Learner says otherwise. */
export const markScan = internalMutation({
  args: attempt,
  returns: v.array(v.string()),
  handler: async (ctx, args) => {
    const { source } = await requireAttempt(ctx, args);
    const languages = [ENGLISH];
    await ctx.db.patch(source, { scan: { languages }, pagesRead: 0 });
    return languages;
  },
});

/** Where the text on some pages stands, from the page `first` on. */
export const placesOn = internalQuery({
  args: { ...attempt.fields, first: v.number(), last: v.number() },
  returns: v.array(v.object({ page: v.number(), items })),
  handler: async (ctx, { first, last, ...args }) => {
    const { source } = await requireAttempt(ctx, args);
    const found: { page: number; items: Doc<"positions">["items"] }[] = [];
    const positions = ctx.db
      .query("positions")
      .withIndex("by_source", (q) => q.eq("source", source).gte("page", first).lte("page", last));
    for await (const { page, items } of positions) found.push({ page, items });
    return found;
  },
});

export const requeue = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    await requeueJob(ctx, await requireAttempt(ctx, args));
    return null;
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
    // With these pages done, if they are read by OCR.
    ocr,
    pages: v.array(
      // The pieces of text on the page, in lists that each fit in one record.
      v.object({ n: v.number(), text: v.string(), heading, positions: v.array(items) }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { pages, totalPages, ocr, ...args }) => {
    const { owner, project, source } = await requireAttempt(ctx, args);
    // There is no better text to be had of a text.
    const [status, fewestWords] = hasPages(sure(await ctx.db.get(source)).kind) ? ["waiting" as const] : ["read" as const, 1];
    for (const { n: page, text, heading, positions } of pages) {
      // `numberPages` puts in the printed numbers, which need the whole book.
      const printed = String(page);
      await ctx.db.insert("pages", { owner, source, n: page, printed, text, heading, status });
      for (const items of positions) {
        await ctx.db.insert("positions", { owner, source, page, items });
      }
      await savePassages(ctx, { owner, project, source, page }, text, fewestWords);
    }
    await ctx.db.patch(source, { pageCount: totalPages, pagesRead: sure(pages.at(-1)).n });
    // A try that got something done doesn't count as broken.
    if (ocr) await ctx.db.patch(args.job, { ocr, broken: undefined });
    return null;
  },
});

/** Makes a page's text findable. */
export async function savePassages(
  ctx: MutationCtx,
  ofPage: { owner: string; project: Id<"projects">; source: Id<"sources">; page: number },
  text: string,
  fewestWords?: number,
) {
  for (const [n, passage] of passagesIn(text, fewestWords).entries()) {
    await ctx.db.insert("passages", { ...ofPage, n, text: passage });
  }
}

/** Saves one of an EPUB's own pages. */
export const saveBookPage = internalMutation({
  args: { ...attempt.fields, first, last, file, outline },
  returns: v.null(),
  handler: async (ctx, { first, last, file, outline, ...args }) => {
    const { owner, source } = await requireAttempt(ctx, args);
    await ctx.db.insert("bookPages", { owner, source, first, last, file, outline });
    return null;
  },
});

/** Names a Source by the title in its file, and its Project too if that is named after it. */
export const nameByTitle = internalMutation({
  args: { ...attempt.fields, title: v.string() },
  returns: v.null(),
  handler: async (ctx, { title, ...args }) => {
    const { source: id, project: projectId } = await requireAttempt(ctx, args);
    const project = sure(await ctx.db.get(projectId));
    const name = shortName(title);
    await ctx.db.patch(id, { name });
    if (project.namedAfter === id) await ctx.db.patch(projectId, { name });
    return null;
  },
});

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
