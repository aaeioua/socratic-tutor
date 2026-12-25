"use node";

import { LiteParse } from "@llamaindex/liteparse";
import type { ParsedPage } from "@llamaindex/liteparse";
import type { FunctionArgs } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { sure } from "./checks";
import { attempt } from "./jobs";
import { isPdf, NOT_A_PDF } from "./pdf";
import { numbersOn, printedNumbers } from "./printedNumbers";

type SavedPage = FunctionArgs<typeof internal.sourceText.savePages>["pages"][number];

// LiteParse leaves out what comes after its limit, 1,000 pages unless told otherwise.
const MAX_PAGES = 100_000;
const PAGES_AT_ONCE = 50;
const NUMBERED_AT_ONCE = 500;
// Convex takes 5 MiB from a Node action in one go, and a character is up to 3 bytes.
const MAX_CHARACTERS_AT_ONCE = 1_000_000;
// It allows 8,192 things in one list and 1 MiB in one record.
const MAX_ITEMS = 4000;

/** A reason that trying the same file again won't change, in words for the Learner. */
class Unreadable extends Error {}

/**
 * Reads the text of a job's Source. It records only what is wrong with the file.
 * Any other error ends the action, and the job list tries again.
 */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const file = await ctx.runQuery(internal.sourceText.fileFor, attempt);
    // What an earlier try left behind.
    const clear = async () => {
      while (await ctx.runMutation(internal.sourceText.clear, attempt));
    };
    await clear();

    try {
      const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
      if (!isPdf(bytes)) throw new Unreadable(NOT_A_PDF);

      const numbers: Parameters<typeof printedNumbers>[0] = [];
      let withText = 0;
      for await (const { totalPages, pages } of readPages(bytes)) {
        for (const page of pages) {
          numbers.push({ label: page.pageLabel, seen: numbersOn(page) });
          // LiteParse leaves out a line that every page has, such as a library's stamp.
          if (page.markdown.trim() !== "") withText++;
        }
        for (const group of inGroups(pages.map(toSave))) {
          await ctx.runMutation(internal.sourceText.savePages, { ...attempt, totalPages, pages: group });
        }
      }
      if (numbers.length === 0) throw new Unreadable(DAMAGED);
      // Some scans have a page or two of text, such as a cover that a library added.
      if (withText < numbers.length / 4) throw new Unreadable(NO_TEXT);

      const printed = printedNumbers(numbers);
      for (let i = 0; i < printed.length; i += NUMBERED_AT_ONCE) {
        const some = printed.slice(i, i + NUMBERED_AT_ONCE);
        await ctx.runMutation(internal.sourceText.numberPages, { ...attempt, first: i + 1, printed: some });
      }
      await ctx.runMutation(internal.sourceText.finish, attempt);
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      await clear();
      await ctx.runMutation(internal.sourceText.refuse, { ...attempt, problem: error.message });
    }
    return null;
  },
});

/** Saves where the text on the sample's pages stands. The text itself comes with the app. */
export const placeSample = internalAction({
  args: { file: v.id("_storage"), source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, { file, source }) => {
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    for await (const { pages } of readPages(bytes)) {
      for (const group of inGroups(pages.map(toSave))) {
        const places = group.map(({ n, positions }) => ({ n, positions }));
        await ctx.runMutation(internal.sample.savePositions, { source, pages: places });
      }
    }
    return null;
  },
});

const DAMAGED = "This file is damaged. Download or export it again, then add the new copy.";
const NO_TEXT =
  "This is a scan without a text layer: its pages are only pictures. The app can't read those yet.";

async function* readPages(bytes: Buffer) {
  const parser = new LiteParse({
    outputFormat: "markdown",
    maxPages: MAX_PAGES,
    ocrEnabled: false,
    imageMode: "off",
    extractLinks: false,
    quiet: true,
  });
  try {
    for await (const { totalPages, result } of parser.parseBatches(bytes, {
      batchSize: PAGES_AT_ONCE,
    })) {
      yield { totalPages, pages: result.pages };
    }
  } catch (error) {
    throw reasonFor(error);
  }
}

function reasonFor(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (!message.startsWith("PDF error:")) return error;
  console.error("LiteParse refused a file:", message);
  if (message.includes("password")) {
    return new Unreadable("This PDF needs a password. Save a copy without one, then add that.");
  }
  if (message.includes("security handler")) {
    return new Unreadable("This PDF is copy-protected, so only its seller's own app can open it.");
  }
  return new Unreadable(DAMAGED);
}

function toSave({ pageNum, markdown, textItems }: ParsedPage): SavedPage {
  const items = textItems
    .filter(({ text }) => text.trim() !== "")
    .map(({ text, x, y, width, height }) => ({ text, x, y, width, height }));
  const positions: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += MAX_ITEMS) positions.push(items.slice(i, i + MAX_ITEMS));
  return { n: pageNum, text: markdown, positions };
}

/** Splits pages so that each group is small enough to save in one go. */
function* inGroups(pages: SavedPage[]) {
  let group: SavedPage[] = [];
  let size = 0;
  for (const page of pages) {
    const length = JSON.stringify(page).length;
    if (group.length > 0 && size + length > MAX_CHARACTERS_AT_ONCE) {
      yield group;
      group = [];
      size = 0;
    }
    group.push(page);
    size += length;
  }
  if (group.length > 0) yield group;
}
