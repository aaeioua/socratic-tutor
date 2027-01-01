"use node";

import { LiteParse } from "@llamaindex/liteparse";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import {
  chaptersFrom,
  contentsRequest,
  headingOutline,
  isUseful,
  SYSTEM,
  unsearchedPages,
  unsorted,
  withSections,
} from "./bookContents";
import type { BookPage, OutlineEntry } from "./bookContents";
import { longestStretch } from "./chapterConcepts";
import { sure } from "./checks";
import { askWith, attempt } from "./jobs";
import type { Attempt } from "./jobs";
import { hasPages } from "./kinds";
import type { SourceKind } from "./kinds";
import type { NoReply, Which } from "./model";

// A page has a few passages, or some dozens at most.
const CLEARED_AT_ONCE = 50;

/** Finds the Chapters of a job's Source with one request, or makes do without a model. */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, kind, name } = await ctx.runQuery(internal.chapters.book, attempt);
    const pages = await pagesOf(ctx, attempt, 1);
    const isText = !hasPages(kind);
    const outline = await outlineOf(ctx, attempt, { file, kind, pageCount: pages.length });

    const makeDo = async ({ problem, broken }: NoReply) => {
      const chapters = inFull(unsorted(outline, pages, name, isText), outline, pages);
      await ctx.runMutation(internal.chapters.makeDo, { ...attempt, chapters, problem, broken });
      return null;
    };

    const which: Which = await ctx.runQuery(internal.jobs.modelOf, attempt);
    const request = contentsRequest(outline, pages, kind, longestStretch(which.context, SYSTEM.length));
    if (!request) {
      const chapters = inFull(chaptersFrom([], pages, name, isText), outline, pages);
      await ctx.runMutation(internal.chapters.finish, { ...attempt, chapters });
      return null;
    }
    const answer = await askWith(ctx, attempt, "concept_map", which, { system: SYSTEM, text: request.text });
    if ("problem" in answer) return await makeDo(answer);

    const starts = request.read(answer.reply);
    if (!starts) {
      console.error("The model's list of Chapters made no sense:", answer.reply.slice(0, 1000));
      const problem = { message: "The model's list of chapters made no sense." };
      return await makeDo({ problem, broken: true });
    }

    const chapters = chaptersFrom(starts, pages, name, isText);
    const listed =
      outline.length > 0
        ? outline.map(({ title, pageIndex }) => ({ title, firstPage: pageIndex + 1 }))
        : starts;
    const unsearched = unsearchedPages(listed, chapters, pages);
    for (let i = 0; i < unsearched.length; i += CLEARED_AT_ONCE) {
      const some = unsearched.slice(i, i + CLEARED_AT_ONCE);
      await ctx.runMutation(internal.chapters.leaveOutOfSearch, { ...attempt, pages: some });
    }
    await ctx.runMutation(internal.chapters.finish, {
      ...attempt,
      chapters: inFull(chapters, outline, pages),
    });
    return null;
  },
});

/** The pages of a job's Source from one to another, or to the last. */
export async function pagesOf(ctx: ActionCtx, attempt: Attempt, first: number, last = Infinity) {
  const pages: BookPage[] = [];
  for (;;) {
    const range = { first: first + pages.length, last };
    const more: BookPage[] = await ctx.runQuery(internal.chapters.somePages, { ...attempt, ...range });
    if (more.length === 0) return pages;
    pages.push(...more);
  }
}

type Book = { file: Id<"_storage">; kind: SourceKind; pageCount: number };

/** A Source's own contents list: that of a PDF or an EPUB, or the headings of a text. */
export async function outlineOf(ctx: ActionCtx, attempt: Attempt, { file, kind, pageCount }: Book) {
  if (kind === "epub") {
    const listed: OutlineEntry[] = await ctx.runQuery(internal.chapters.listed, attempt);
    if (isUseful(listed)) return listed;
  }
  if (!hasPages(kind)) return headingOutline(await pagesOf(ctx, attempt, 1));
  return await pdfOutline(Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer()), pageCount);
}

/** Reading the whole text again isn't needed for it. */
async function pdfOutline(bytes: Buffer, pageCount: number): Promise<OutlineEntry[]> {
  const parser = new LiteParse({ maxPages: 1, ocrEnabled: false, imageMode: "off", quiet: true });
  const { outline } = await parser.parse(bytes);
  const entries = outline
    .map(({ level, title, pageIndex }) => ({
      level,
      title: title.replaceAll(/\s+/g, " ").trim(),
      pageIndex,
    }))
    // Some entries point nowhere.
    .filter(({ title, pageIndex }) => title !== "" && pageIndex >= 0 && pageIndex < pageCount);
  return isUseful(entries) ? entries : [];
}

/** What to save of the Chapters: their sections, the numbers printed on their pages, and how long their text is. */
function inFull(chapters: ReturnType<typeof chaptersFrom>, outline: OutlineEntry[], pages: BookPage[]) {
  return withSections(chapters, outline, pages).map((chapter) => ({
    ...chapter,
    first: sure(pages[chapter.firstPage - 1]).printed,
    last: sure(pages[chapter.lastPage - 1]).printed,
    length: pages.slice(chapter.firstPage - 1, chapter.lastPage).reduce((sum, { text }) => sum + text.length, 0),
  }));
}
