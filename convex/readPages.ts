"use node";

import { LiteParse } from "@llamaindex/liteparse";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { sure } from "./checks";
import { attempt } from "./jobs";
import { askForWhole } from "./model";
import { needsVision, PROMPT, SYSTEM, transcriptIn } from "./pageReading";

// Enough for small subscripts. Models make anything larger smaller again.
const DOTS_PER_INCH = 150;
const LONGEST_SIDE = 2000;
// Claude takes 5 MB, counted after the picture has been written as text.
const MOST_BYTES = 3_500_000;

/** Picks the pages of a job's Chapter that the vision model has to read. */
export const choose = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, firstPage, lastPage } = await ctx.runQuery(internal.pages.toChooseFrom, attempt);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const parser = new LiteParse({
      outputFormat: "markdown",
      targetPages: `${firstPage}-${lastPage}`,
      maxPages: lastPage,
      ocrEnabled: false,
      imageMode: "off",
      includeComplexity: true,
      extractBlocks: true,
      quiet: true,
    });
    const { pages } = await parser.parse(bytes);
    const chosen = pages.filter(needsVision).map(({ pageNum }) => pageNum);
    await ctx.runMutation(internal.pages.saveChoice, { ...attempt, pages: chosen });
    return null;
  },
});

/** Has the vision model read a job's page. */
export const read = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const { file, page, lines, around } = await ctx.runQuery(internal.pages.toRead, attempt);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const base64 = (await pictureOf(bytes, page)).toString("base64");

    const images = [{ type: "image/png" as const, base64 }];
    const answer = await askForWhole("reading", { system: SYSTEM, text: PROMPT, images });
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

/** Draws a page, as large as a model has use for. */
async function pictureOf(bytes: Buffer, page: number) {
  for (let dpi = DOTS_PER_INCH; ; dpi *= 0.7) {
    const [picture] = await new LiteParse({ dpi, quiet: true }).screenshot(bytes, [page]);
    const { width, height, imageBuffer } = sure(picture);
    if (Math.max(width, height) <= LONGEST_SIDE && imageBuffer.length <= MOST_BYTES) return imageBuffer;
  }
}
