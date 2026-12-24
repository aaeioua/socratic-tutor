"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { conceptsRequest, partsRequest, sectionsUpTo, SYSTEM } from "./chapterConcepts";
import { outlineOf, pagesOf } from "./findChapters";
import { attempt } from "./jobs";
import { askForConceptMap, type NoReply } from "./model";

/** Finds the Concepts of a job's Chapter with one request, and their Parts with another. */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt): Promise<null> => {
    const work = await ctx.runQuery(internal.concepts.work, attempt);
    const { book, file, pageCount } = work;
    const chapter = book.find(({ _id }) => _id === work.chapter)!;
    const pages = await pagesOf(ctx, attempt, chapter.firstPage, chapter.lastPage);
    const bytes = Buffer.from(await (await ctx.storage.get(file))!.arrayBuffer());
    const outline = await outlineOf(bytes, pageCount);

    const putOff = async ({ problem, broken }: NoReply) => {
      await ctx.runMutation(internal.concepts.putOff, { ...attempt, problem, broken });
      return null;
    };
    const makesNoSense = async (what: string, reply: string) => {
      console.error(`The model's ${what} made no sense:`, reply.slice(0, 1000));
      return await putOff({ problem: { message: `The model's ${what} made no sense.` }, broken: true });
    };

    const request = conceptsRequest(chapter, sectionsUpTo(chapter, book, outline, pages), pages);
    const first = work.firstReply
      ? { reply: work.firstReply }
      : await askForConceptMap({ system: SYSTEM, text: request.text });
    if ("problem" in first) return await putOff(first);
    const found = request.read(first.reply);
    if (!found) return await makesNoSense("list of Concepts", first.reply);
    await ctx.runMutation(internal.concepts.keepFirstReply, { ...attempt, firstReply: first.reply });

    const split = partsRequest(found.concepts);
    const second = await askForConceptMap({ system: SYSTEM, text: split.text });
    if ("problem" in second) return await putOff(second);
    const parts = split.read(second.reply);
    if (!parts) return await makesNoSense("list of Parts", second.reply);

    await ctx.runMutation(internal.concepts.finish, {
      ...attempt,
      concepts: found.concepts.map((concept, i) => ({ ...concept, parts: parts[i]! })),
      links: found.links,
      earlier: found.earlier.map(({ section, ...link }) => ({
        ...link,
        chapter: section.chapter._id,
        section: section.title,
      })),
    });
    return null;
  },
});
