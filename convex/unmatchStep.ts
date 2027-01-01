/**
 * "Not the same": a Chapter was matched to a Concept that is another idea. A model writes the Chapter's version
 * here, and conceptEdits.ts makes it a Concept of its own.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery, query } from "./_generated/server";
import { fieldsIn } from "./bookContents";
import { isText, longestStretch, partsIn } from "./chapterConcepts";
import { sure } from "./checks";
import { requireMatch, toUnmatch } from "./conceptEdits";
import { CONCEPT_IS, PART_RULES, SYSTEM } from "./conceptPrompt";
import { conceptsOf } from "./concepts";
import { withoutMarkers } from "./markers";
import { matchesOf } from "./merges";
import { askForWhole } from "./model";
import type { Problem } from "./model";
import { modelFor } from "./modelSettings";
import { requireConcept, requireOwner } from "./owner";
import { bestText } from "./pageReading";
import { pageOf } from "./pages";
import schema, { problem, which } from "./schema";

const { name, can } = schema.tables.concepts.validator.fields;
const { title } = schema.tables.chapters.validator.fields;

/** The Chapters that teach a Concept, the one it was found in first at the start, and which of them were matched to it. */
export const chapters = query({
  args: { concept: v.id("concepts") },
  returns: v.array(v.object({ _id: v.id("chapters"), title, source: v.string(), isMatch: v.boolean() })),
  handler: async (ctx, args) => {
    const concept = await requireConcept(ctx, await requireOwner(ctx), args.concept);
    const matches = await matchesOf(ctx, concept);
    const ids = [...new Set(concept.quotes.map(({ chapter }) => chapter))];
    return await Promise.all(
      ids.map(async (_id) => {
        const { title, source } = sure(await ctx.db.get(_id));
        return { _id, title, source: sure(await ctx.db.get(source)).name, isMatch: matches.includes(_id) };
      }),
    );
  },
});

/** Has a Chapter's version of a Concept be one of its own. If no model can write it, the match stays. */
export const notTheSame = action({
  args: toUnmatch,
  returns: v.union(v.object({ problem }), v.object({ concept: v.id("concepts") })),
  handler: async (ctx, args): Promise<{ problem: Problem } | { concept: Id<"concepts"> }> => {
    const asked: FunctionReturnType<typeof internal.unmatchStep.matched> = await ctx.runQuery(internal.unmatchStep.matched, args);
    const answer = await askForWhole({ ctx, owner: await requireOwner(ctx), spentOn: { project: asked.project } }, "concept_map", asked.which, { system: SYSTEM, text: versionPrompt(asked) }, new AbortController().signal);
    if ("problem" in answer) return { problem: answer.problem };
    const version = versionIn(answer.reply);
    if (!version) {
      console.error("The model's Concept made no sense:", answer.reply.slice(0, 1000));
      return { problem: { message: "The model's answer made no sense." } };
    }
    return { concept: await ctx.runMutation(internal.conceptEdits.unmatch, { ...args, ...version }) };
  },
});

const asked = v.object({
  project: v.id("projects"),
  // The model to ask.
  which,
  chapter: title,
  // The quotes by which it was matched.
  words: v.array(v.string()),
  pages: v.array(v.object({ n: v.number(), text: v.string() })),
  // The Concept that it isn't the same as.
  old: v.object({ name, can, parts: v.array(v.string()) }),
  // The others that the Chapter teaches.
  others: v.array(name),
});

/** What the model is told of a match. */
export const matched = internalQuery({
  args: toUnmatch,
  returns: asked,
  handler: async (ctx, args) => {
    const { concept, chapter, matched } = await requireMatch(ctx, args);
    const which = await modelFor(ctx, concept, "concept_map");
    const longest = longestStretch(which.context, "");
    const pages = [];
    let length = 0;
    for (const n of [...new Set(matched.flatMap(({ pages }) => pages))].toSorted((a, b) => a - b)) {
      const page = await pageOf(ctx, chapter.source, n);
      if (!page) continue;
      const { text } = bestText(page);
      length += text.length;
      if (pages.length > 0 && length > longest) break;
      pages.push({ n, text });
    }
    const others = (await conceptsOf(ctx, concept.project)).filter(
      ({ _id, quotes }) => _id !== concept._id && quotes.some((quote) => quote.chapter === chapter._id),
    );
    return {
      project: concept.project,
      which,
      chapter: chapter.title,
      words: matched.map(({ words }) => words).filter(isText),
      pages,
      old: { name: concept.name, can: concept.can, parts: concept.parts.map(({ text }) => text) },
      others: others.map(({ name }) => name),
    };
  },
});

function versionPrompt({ chapter, words, pages, old, others }: Infer<typeof asked>) {
  const quoted = words.map((one) => `"${one}"`).join(" and ");
  const about = [
    `The chapter "${chapter}" was taken to teach this Concept, which the learner's map has from elsewhere:`,
    `${old.name}. ${old.can} Parts: ${old.parts.join("; ")}.`,
  ];
  return `${CONCEPT_IS}

${about.map(withoutMarkers).join("\n")}

The learner says that it isn't the same: what the chapter teaches there is a different idea. Write the Concept that the chapter does teach there, from the pages below.${quoted ? ` It is the idea around these words of the chapter: ${withoutMarkers(quoted)}.` : ""}

Rules:
- Say what the chapter itself teaches, in its own setting and terms. Don't describe how it differs from the Concept above, and don't mention that one.
- One well-chosen open question must be enough for a tutor to judge whether the learner has the Concept.
- Name it the way the book does, in at most 8 words, but not with the name of the Concept above. If the book's name is the same, add what tells them apart, such as the kind of object.${
    others.length > 0 ? `\n- The map has these Concepts from the chapter already, so write none of them: ${withoutMarkers(others.join("; "))}.` : ""
  }
- Split it into 2 to 4 parts that a learner could get right or wrong separately. ${PART_RULES}
- Write maths as plain Unicode, not LaTeX.

The pages:
${pages.map(({ n, text }) => `<page n="${n}">\n${withoutMarkers(text)}\n</page>`).join("\n")}

Return {"name": "...", "shows": "...", "parts": ["...", "..."]}. "shows" is one sentence starting "Can", saying what a good answer demonstrates.`;
}

/** The Concept in a reply, or null if it isn't whole. */
function versionIn(reply: string) {
  const { name, shows, parts: listed } = fieldsIn(reply);
  const parts = partsIn(listed);
  return isText(name) && isText(shows) && parts ? { name, can: shows, parts } : null;
}
