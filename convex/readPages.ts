"use node";

import { LiteParse } from "@llamaindex/liteparse";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { sure } from "./checks";
import { askForJob, attempt, MAX_PAGES } from "./jobs";
import { MOST_IMAGE_BYTES } from "./model";
import { needsVision, PROMPT, SYSTEM, transcriptIn } from "./pageReading";

type Limits = { dotsPerInch: number; longestSide: number; mostBytes: number };
// Enough for small subscripts. Models make anything larger smaller again.
const TO_READ: Limits = { dotsPerInch: 150, longestSide: 2000, mostBytes: MOST_IMAGE_BYTES };
// Smaller, because the tutor has the text too, and a Thread can have many, which go with every message of it.
const FOR_TUTOR: Limits = { dotsPerInch: 130, longestSide: 1600, mostBytes: 1_000_000 };
const PAGES_AT_ONCE = 50;

/** How a page is looked at to tell whether the vision model has to read it. */
const LOOKING = {
  outputFormat: "markdown",
  ocrEnabled: false,
  imageMode: "off",
  includeComplexity: true,
  extractBlocks: true,
  quiet: true,
} as const;

/** Picks the pages of a job's Chapter that the vision model has to read. */
export const choose = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, firstPage, lastPage } = await ctx.runQuery(internal.pages.toChooseFrom, attempt);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const parser = new LiteParse({ ...LOOKING, targetPages: `${firstPage}-${lastPage}`, maxPages: lastPage });
    const { pages } = await parser.parse(bytes);
    const chosen = pages.filter(needsVision).map(({ pageNum }) => pageNum);
    await ctx.runMutation(internal.pages.saveChoice, { ...attempt, pages: chosen });
    return null;
  },
});

/** Picks the pages of a job's whole book that the vision model has to read. No model is asked. */
export const chooseInBook = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const file = await ctx.runQuery(internal.pages.bookToChooseFrom, attempt);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const parser = new LiteParse({ ...LOOKING, maxPages: MAX_PAGES });
    const chosen: number[] = [];
    // A whole book at once would take much memory.
    for await (const { result } of parser.parseBatches(bytes, { batchSize: PAGES_AT_ONCE })) {
      chosen.push(...result.pages.filter(needsVision).map(({ pageNum }) => pageNum));
    }
    await ctx.runMutation(internal.pages.saveBookChoice, { ...attempt, pages: chosen });
    return null;
  },
});

/** Has the vision model read a job's page. */
export const read = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, page, lines, around, stronger } = await ctx.runQuery(internal.pages.toRead, attempt);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const base64 = (await pictureOf(bytes, page, TO_READ)).toString("base64");

    const images = [{ type: "image/png" as const, base64 }];
    const answer = await askForJob(ctx, attempt, stronger ? "careful_reading" : "reading", { system: SYSTEM, text: PROMPT, images });
    if ("problem" in answer) {
      // If the fault is with this page, it counts as read badly.
      const { problem, broken } = answer;
      if (broken) await ctx.runMutation(internal.pages.misread, attempt);
      else await ctx.runMutation(internal.pages.putOff, { ...attempt, problem });
      return null;
    }

    const { reply, model, nearLimit } = answer;
    const text = transcriptIn(reply, lines, around);
    if (text === null) await ctx.runMutation(internal.pages.misread, { ...attempt, nearLimit });
    else await ctx.runMutation(internal.pages.save, { ...attempt, text, model, nearLimit });
    return null;
  },
});

/** Draws pages for the tutor, always the same from the same file, with null for one that can't be drawn. */
export const draw = internalAction({
  args: { pages: v.array(v.object({ file: v.id("_storage"), page: v.number() })) },
  returns: v.array(v.union(v.bytes(), v.null())),
  handler: async (ctx, { pages }) => {
    const pictures: (ArrayBuffer | null)[] = [];
    let open: { file: Id<"_storage">; bytes: Buffer } | undefined;
    for (const { file, page } of pages) {
      try {
        if (open?.file !== file) open = { file, bytes: Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer()) };
        pictures.push(new Uint8Array(await pictureOf(open.bytes, page, FOR_TUTOR)).buffer);
      } catch (error) {
        console.error(`Page ${page} couldn't be drawn for the tutor:`, error);
        pictures.push(null);
      }
    }
    return pictures;
  },
});

/** Draws a page as large as these limits let it be. */
async function pictureOf(bytes: Buffer, page: number, { dotsPerInch, longestSide, mostBytes }: Limits) {
  for (let dpi = dotsPerInch; ; dpi *= 0.7) {
    const [picture] = await new LiteParse({ dpi, quiet: true }).screenshot(bytes, [page]);
    const { width, height, imageBuffer } = sure(picture);
    if (Math.max(width, height) <= longestSide && imageBuffer.length <= mostBytes) return imageBuffer;
  }
}
