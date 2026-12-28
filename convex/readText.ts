"use node";

import { LiteParse } from "@llamaindex/liteparse";
import type { ParsedPage } from "@llamaindex/liteparse";
import type { FunctionArgs } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { sure } from "./checks";
import { bookOf } from "./epubPages";
import type { BookPage } from "./epubPages";
import { attempt } from "./jobs";
import type { Attempt } from "./jobs";
import { isPdf, UNKNOWN_KIND } from "./pdf";
import { ENGLISH, namesOf } from "./languages";
import { folderWith, NoLanguage } from "./languageFiles";
import { hasPages } from "./kinds";
import type { SourceKind } from "./kinds";
import type { Piece } from "./pieces";
import { numbersOn, printedNumbers } from "./printedNumbers";
import { NO_TEXT, textIn } from "./textFile";
import { piecesOf } from "./textPieces";
import { DAMAGED, Unreadable } from "./unreadable";
import { piecesOfCopy } from "./webArticle";

type SavedPage = FunctionArgs<typeof internal.sourceText.savePages>["pages"][number];

// LiteParse leaves out what comes after its limit, 1,000 pages unless told otherwise.
const MAX_PAGES = 100_000;
const PAGES_AT_ONCE = 50;
const PIECES_AT_ONCE = 100;
// Each waits for Convex to store a file, and a novel has more than a hundred.
const BOOK_PAGES_AT_ONCE = 6;
const NUMBERED_AT_ONCE = 500;
// OCR takes from a fifth of a second to some seconds a page. What is done of these is lost in a restart.
const SCANNED_AT_ONCE = 8;
// Convex ends an action after 25 minutes.
const LONGEST_TRY_MS = 10 * 60_000;
// Leaves some of the computer to the Learner. More would take more memory too.
const OCR_WORKERS = 4;
// How sure OCR is of a line, from 0 to 1. On 12 pages of a book's scan, it was this sure of 71% of the letters or
// more. On pages in Russian and Greek read as English, and garbled ones, of about a third.
const SURE_ENOUGH = 0.8;
const FEWEST_LETTERS = 50;
// Convex takes 5 MiB from a Node action in one go, and a character is up to 3 bytes.
const MAX_CHARACTERS_AT_ONCE = 1_000_000;
// It allows 8,192 things in one list and 1 MiB in one record.
const MAX_ITEMS = 4000;
// Of all pages. Some scans have a page or two of text, such as a cover that a library added.
const FEWEST_WITH_TEXT = 1 / 4;

/**
 * Reads the text of a job's Source. It records only what is wrong with the file.
 * Any other error ends the action, and the job list tries again.
 */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt): Promise<null> => {
    const { file, kind, scan, ocr, pageCount } = await ctx.runQuery(internal.sourceText.toRead, attempt);
    const clear = async () => {
      while (await ctx.runMutation(internal.sourceText.clear, attempt));
    };
    // What an earlier try left behind, unless it was a scan and this one goes on from there.
    if (!ocr) await clear();

    try {
      const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
      if (!hasPages(kind)) {
        if (kind === "epub") await saveBook(ctx, attempt, bytes);
        else await savePieces(ctx, attempt, unlessTooDeep(() => piecesIn(bytes, kind)));
        await ctx.runMutation(internal.sourceText.finish, attempt);
        return null;
      }
      if (!isPdf(bytes)) throw new Unreadable(UNKNOWN_KIND);

      if (scan) return await readScan(ctx, attempt, bytes, scan.languages, ocr && { ...ocr, last: sure(pageCount) });

      const numbers: Numbers = [];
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
      if (withText < numbers.length * FEWEST_WITH_TEXT) {
        await clear();
        const languages: string[] = await ctx.runMutation(internal.sourceText.markScan, attempt);
        return await readScan(ctx, attempt, bytes, languages);
      }
      await finish(ctx, attempt, numbers);
    } catch (error) {
      if (!(error instanceof Unreadable || error instanceof NoLanguage)) throw error;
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

/** Saves a text in pieces, each in the place of a page. They have no printed numbers and need no better reading. */
async function savePieces(ctx: ActionCtx, attempt: Attempt, pieces: Piece[]) {
  const pages = pieces.map((piece, i) => ({ n: i + 1, ...piece, positions: [] }));
  if (pages.length === 0) throw new Unreadable(NO_TEXT);
  for (const group of inGroups(pages, PIECES_AT_ONCE)) {
    await ctx.runMutation(internal.sourceText.savePages, { ...attempt, totalPages: pages.length, pages: group });
  }
}

/** Saves an EPUB: its text in pieces, and its own pages to read. */
async function saveBook(ctx: ActionCtx, attempt: Attempt, bytes: Uint8Array) {
  const { title, pieces, pages } = unlessTooDeep(() => bookOf(bytes));
  if (title) await ctx.runMutation(internal.sourceText.nameByTitle, { ...attempt, title });
  await savePieces(ctx, attempt, pieces);
  const left = pages.values();
  const saveNext = async () => {
    for (const page of left) await saveBookPage(ctx, attempt, page);
  };
  await Promise.all(Array.from({ length: BOOK_PAGES_AT_ONCE }, saveNext));
}

async function saveBookPage(ctx: ActionCtx, attempt: Attempt, { first, last, outline, html }: BookPage) {
  const file = await ctx.storage.store(new Blob([html()], { type: "text/html" }));
  try {
    await ctx.runMutation(internal.sourceText.saveBookPage, { ...attempt, first, last, outline, file });
  } catch (error) {
    // The Source may have been removed meanwhile. Nothing would lead to the file.
    await ctx.storage.delete(file);
    throw error;
  }
}

function piecesIn(bytes: Uint8Array, kind: SourceKind) {
  if (kind === "web") return piecesOfCopy(new TextDecoder().decode(bytes));
  const read = textIn(bytes);
  if ("problem" in read) throw new Unreadable(read.problem);
  return piecesOf(read.text, kind);
}

function unlessTooDeep<Read>(read: () => Read) {
  try {
    return read();
  } catch (error) {
    // It goes one call deeper with each list in a list, or quote in a quote.
    if (error instanceof RangeError) throw new Unreadable("The lists or quotes in this text are nested too deeply for the app to read.");
    throw error;
  }
}

type Numbers = Parameters<typeof printedNumbers>[0];
type Ocr = NonNullable<FunctionArgs<typeof internal.sourceText.savePages>["ocr"]>;

/**
 * Reads the pages of a scan by OCR, from the first that isn't done. They are saved a few at a time, so that a
 * restart costs little. If it takes too long for one action, another goes on.
 */
async function readScan(
  ctx: ActionCtx,
  attempt: Attempt,
  bytes: Buffer,
  languages: string[],
  done?: Ocr & { last: number },
): Promise<null> {
  const began = Date.now();
  const tessdataPath = await folderWith(languages);
  let { nextPage, legible, last } = done ?? { nextPage: 1, legible: 0, last: Infinity };
  // An earlier try may have done them all, without the printed numbers.
  while (nextPage <= last) {
    if (Date.now() - began > LONGEST_TRY_MS) {
      await ctx.runMutation(internal.sourceText.requeue, attempt);
      return null;
    }
    const parser = new LiteParse({
      ...AS_TEXT,
      ocrEnabled: true,
      // Not the other one that LiteParse has, should that ever be there.
      ocrBackend: "tesseract",
      ocrLanguage: languages.join("+"),
      tessdataPath,
      numWorkers: OCR_WORKERS,
      targetPages: `${nextPage}-${nextPage + SCANNED_AT_ONCE - 1}`,
    });
    const { totalPages, pages } = await parser.parse(bytes).catch((error: unknown) => {
      throw reasonFor(error);
    });
    // Or this would never end.
    if (pages.length === 0) throw new Error(`LiteParse left out page ${nextPage}.`);
    last = totalPages;
    const readable = new Set(pages.filter(isLegible).map(({ pageNum }) => pageNum));
    for (const group of inGroups(pages.map(toSave).map(withoutHeadings))) {
      legible += group.filter(({ n }) => readable.has(n)).length;
      nextPage = sure(group.at(-1)).n + 1;
      await ctx.runMutation(internal.sourceText.savePages, { ...attempt, totalPages, pages: group, ocr: { nextPage, legible } });
    }
  }
  if (legible < (nextPage - 1) * FEWEST_WITH_TEXT) throw new Unreadable(hardlyAnyText(languages));

  // Without OCR this is quick, and an earlier try may have read some of the pages.
  const numbers: Numbers = [];
  for await (const { pages } of readPages(bytes)) {
    const [first, last] = [sure(pages[0]).pageNum, sure(pages.at(-1)).pageNum];
    const places = await ctx.runQuery(internal.sourceText.placesOn, { ...attempt, first, last });
    for (const { pageNum, pageLabel, height } of pages) {
      const textItems = places.filter(({ page }) => page === pageNum).flatMap(({ items }) => items);
      numbers.push({ label: pageLabel, seen: numbersOn({ height, textItems }) });
    }
  }
  await finish(ctx, attempt, numbers);
  return null;
}

/** Whether OCR has made out more than a few letters of a page. In the wrong script, it guesses at them. */
function isLegible({ textItems }: ParsedPage) {
  const letters = { all: 0, sure: 0 };
  for (const { text, confidence } of textItems) {
    const count = text.match(/\p{L}/gu)?.length ?? 0;
    // Without one, it isn't from OCR, such as a library's stamp.
    if (confidence === undefined) continue;
    letters.all += count;
    if (confidence >= SURE_ENOUGH) letters.sure += count;
  }
  return letters.sure >= FEWEST_LETTERS && letters.sure >= letters.all / 2;
}

function hardlyAnyText(languages: string[]) {
  const other = languages.length === 1 && languages[0] === ENGLISH ? "isn't in English" : "is in another language";
  return (
    `This is a scan, and the app found hardly any text on its pages in ${namesOf(languages)}. If the book ${other}, ` +
    "choose that. If not, the pages may be too faint or blurred, and a better scan would help."
  );
}

/** Puts in the printed numbers, which need the whole book. */
async function finish(ctx: ActionCtx, attempt: Attempt, numbers: Numbers) {
  const printed = printedNumbers(numbers);
  for (let i = 0; i < printed.length; i += NUMBERED_AT_ONCE) {
    const some = printed.slice(i, i + NUMBERED_AT_ONCE);
    await ctx.runMutation(internal.sourceText.numberPages, { ...attempt, first: i + 1, printed: some });
  }
  await ctx.runMutation(internal.sourceText.finish, attempt);
}

const AS_TEXT = {
  outputFormat: "markdown",
  maxPages: MAX_PAGES,
  imageMode: "off",
  extractLinks: false,
  quiet: true,
} as const;

async function* readPages(bytes: Buffer) {
  const parser = new LiteParse({ ...AS_TEXT, ocrEnabled: false });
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

/**
 * LiteParse tells headings by the height of their letters, which OCR only guesses at. On 32 pages of a book's scan,
 * one of 45 was a section's title, and the others were bits of formulas and sentences. The Chapters' sections and the
 * request for Concepts go by them, so none are better than these.
 */
function withoutHeadings(page: SavedPage): SavedPage {
  return { ...page, text: page.text.replaceAll(/^#{1,6}\s+/gm, "") };
}

/** Splits pages so that each group is small enough to save in one go. */
function* inGroups(pages: SavedPage[], most = Infinity) {
  let group: SavedPage[] = [];
  let size = 0;
  for (const page of pages) {
    const length = JSON.stringify(page).length;
    if (group.length === most || (group.length > 0 && size + length > MAX_CHARACTERS_AT_ONCE)) {
      yield group;
      group = [];
      size = 0;
    }
    group.push(page);
    size += length;
  }
  if (group.length > 0) yield group;
}
