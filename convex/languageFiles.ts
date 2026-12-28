"use node";

// The files that OCR needs to read a language. They are in a volume that only this uses, because LiteParse reads
// them from a folder. The app's container puts English there.
import { v } from "convex/values";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { sure } from "./checks";
import { attempt } from "./jobs";
import { namesOf } from "./languages";

// Three times as fast as the ones that LiteParse would get, and as good on a book's scan. This version of
// them, so that a language is the same whenever it is downloaded.
const FILES = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd";
// The largest is 13 MB.
const DOWNLOAD_TIME = 5 * 60_000;

/** A language that isn't here and can't be downloaded, in words for the Learner. */
export class NoLanguage extends Error {}

/** Gets those of the languages that aren't here yet, and returns the folder with all of them. */
export async function folderWith(languages: string[]) {
  const folder = sure(process.env.LANGUAGES_FOLDER);
  for (const language of languages) {
    const file = path.join(folder, `${language}.traineddata`);
    if (await isThere(file)) continue;
    // Under its own name only once it is whole, whatever stops this.
    const part = path.join(folder, `${randomUUID()}.part`);
    try {
      const answer = await fetch(`${FILES}/${language}.traineddata`, { signal: AbortSignal.timeout(DOWNLOAD_TIME) });
      if (!answer.ok) throw new Error(`The answer was ${answer.status}.`);
      await fs.writeFile(part, new Uint8Array(await answer.arrayBuffer()));
      await fs.rename(part, file);
    } catch (error) {
      await fs.rm(part, { force: true });
      console.error(`The language ${language} couldn't be downloaded:`, error);
      throw new NoLanguage(
        `${namesOf([language])} couldn't be downloaded. Check that this computer is on the internet, then try again.`,
      );
    }
  }
  return folder;
}

async function isThere(file: string) {
  return await fs.access(file).then(
    () => true,
    () => false,
  );
}

/** Gets the languages of a job, and then has its scan read again in them. */
export const getThenRead = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    try {
      await folderWith(await ctx.runQuery(internal.scans.languagesFor, attempt));
    } catch (error) {
      if (!(error instanceof NoLanguage)) throw error;
      await ctx.runMutation(internal.scans.giveUp, { ...attempt, problem: error.message });
      return null;
    }
    await ctx.runMutation(internal.scans.startOver, attempt);
    return null;
  },
});
