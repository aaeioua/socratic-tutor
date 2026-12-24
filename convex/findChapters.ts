"use node";

import { LiteParse } from "@llamaindex/liteparse";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { type ActionCtx, internalAction } from "./_generated/server";
import {
  type BookPage,
  chaptersFrom,
  contentsRequest,
  isUseful,
  type OutlineEntry,
  SYSTEM,
  unsearchedPages,
  unsorted,
} from "./bookContents";
import { type Attempt, attempt } from "./jobs";
import { ask, BrokeOff, ModelError, type Problem } from "./model";

// A page has a few passages, or some dozens at most.
const CLEARED_AT_ONCE = 50;

/** Finds the Chapters of a job's Source with one request, or makes do without a model. */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, name } = await ctx.runQuery(internal.chapters.book, attempt);
    const pages = await pagesOf(ctx, attempt);
    const bytes = Buffer.from(await (await ctx.storage.get(file))!.arrayBuffer());
    const outline = await outlineOf(bytes, pages.length);

    const makeDo = async (problem: Problem, broken = false) => {
      const chapters = withPrinted(unsorted(outline, pages, name), pages);
      await ctx.runMutation(internal.chapters.makeDo, { ...attempt, chapters, problem, broken });
      return null;
    };

    const request = contentsRequest(outline, pages);
    let reply = "";
    try {
      await ask(
        {
          job: "concept_map",
          system: SYSTEM,
          messages: [{ role: "learner", text: request.text }],
        },
        (soFar) => {
          reply = soFar;
        },
        new AbortController().signal,
      );
    } catch (error) {
      if (error instanceof ModelError) return await makeDo(error.problem);
      if (error instanceof BrokeOff) {
        return await makeDo({ message: "The connection to the model broke off." });
      }
      throw error;
    }

    const starts = request.read(reply);
    if (!starts) {
      console.error("The model's list of Chapters made no sense:", reply.slice(0, 1000));
      return await makeDo({ message: "The model's list of Chapters made no sense." }, true);
    }

    const chapters = chaptersFrom(starts, pages, name);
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
      chapters: withPrinted(chapters, pages),
    });
    return null;
  },
});

async function pagesOf(ctx: ActionCtx, attempt: Attempt) {
  const pages: BookPage[] = [];
  for (;;) {
    const after = pages.length;
    const more: BookPage[] = await ctx.runQuery(internal.chapters.somePages, { ...attempt, after });
    if (more.length === 0) return pages;
    pages.push(...more);
  }
}

/** The PDF's own contents list. Reading the whole text again isn't needed for it. */
async function outlineOf(bytes: Buffer, pageCount: number): Promise<OutlineEntry[]> {
  const parser = new LiteParse({ maxPages: 1, ocrEnabled: false, imageMode: "off", quiet: true });
  const { outline } = await parser.parse(bytes);
  const entries = outline
    .map(({ level, title, pageIndex }) => ({
      level,
      title: title.replace(/\s+/g, " ").trim(),
      pageIndex,
    }))
    // Some entries point nowhere.
    .filter(({ title, pageIndex }) => title !== "" && pageIndex >= 0 && pageIndex < pageCount);
  return isUseful(entries) ? entries : [];
}

function withPrinted(chapters: ReturnType<typeof chaptersFrom>, pages: BookPage[]) {
  return chapters.map((chapter) => ({
    ...chapter,
    first: pages[chapter.firstPage - 1]!.printed,
    last: pages[chapter.lastPage - 1]!.printed,
  }));
}
