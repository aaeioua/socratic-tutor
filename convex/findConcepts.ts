"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { conceptsRequest, nextStretch, partsRequest, sectionsUpTo } from "./chapterConcepts";
import { SYSTEM } from "./conceptPrompt";
import { sure } from "./checks";
import { outlineOf, pagesOf } from "./findChapters";
import { askForJob, attempt } from "./jobs";
import type { NoReply, Problem } from "./model";

/**
 * Finds the Concepts of a job's Chapter with one request, and the Parts of the
 * new ones with another. If the Chapter is too long for that, it does a stretch
 * of it, and the job's next try does the next.
 */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt): Promise<null> => {
    const work = await ctx.runQuery(internal.foundConcepts.work, attempt);
    const { book, file, pageCount, map, waiting } = work;
    const chapter = sure(book.find(({ _id }) => _id === work.chapter));
    const whole = await pagesOf(ctx, attempt, chapter.firstPage, chapter.lastPage);
    const bytes = Buffer.from(await sure(await ctx.storage.get(file)).arrayBuffer());
    const outline = await outlineOf(bytes, pageCount);

    const putOff = async ({ problem, broken }: NoReply, nearLimit?: Problem) => {
      await ctx.runMutation(internal.foundConcepts.putOff, { ...attempt, problem, broken, nearLimit });
      return null;
    };
    const makesNoSense = async (what: string, { reply, nearLimit }: { reply: string; nearLimit?: Problem }) => {
      console.error(`The model's ${what} made no sense:`, reply.slice(0, 1000));
      return await putOff({ problem: { message: `The model's ${what} made no sense.` }, broken: true }, nearLimit);
    };

    const sections = sectionsUpTo(chapter, book, outline, whole);
    const left = whole.filter(({ n }) => n >= (work.fromPage ?? 0));
    const { pages, next } = nextStretch(left, sections);
    const isStretch = pages.length < whole.length;
    const request = conceptsRequest({ chapter, sections, pages, isStretch, map, waiting });
    // One from before an update of the app may no longer make sense.
    const isKept = work.firstReply && request.read(work.firstReply);
    const first = isKept
      ? { reply: sure(work.firstReply), nearLimit: undefined }
      : await askForJob(ctx, attempt, "concept_map", { system: SYSTEM, text: request.text });
    if ("problem" in first) return await putOff(first);
    const found = request.read(first.reply);
    if (!found) return await makesNoSense("list of Concepts", first);

    let { nearLimit } = first;
    let parts: string[][] = [];
    if (found.concepts.length > 0) {
      await ctx.runMutation(internal.foundConcepts.keepFirstReply, { ...attempt, firstReply: first.reply });
      const split = partsRequest(found.concepts);
      const second = await askForJob(ctx, attempt, "concept_map", { system: SYSTEM, text: split.text });
      if ("problem" in second) return await putOff(second);
      const lists = split.read(second.reply);
      if (!lists) return await makesNoSense("list of Parts", second);
      parts = lists;
      nearLimit = second.nearLimit;
    }

    await ctx.runMutation(internal.foundConcepts.finish, {
      ...attempt,
      matched: found.matched,
      concepts: found.concepts.map((concept, i) => ({ ...concept, parts: sure(parts[i]) })),
      links: found.links,
      earlier: found.earlier.map(({ section, ...link }) => ({
        ...link,
        chapter: section.chapter._id,
        section: section.title,
      })),
      reliedOn: found.reliedOn,
      next,
      nearLimit,
    });
    return null;
  },
});
