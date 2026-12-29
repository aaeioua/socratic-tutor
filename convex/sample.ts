// A Project to try the tutor on without a book of one's own. `load-sample` in
// server/ hands over what is in the folder sample/.
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { withSections } from "./bookContents";
import { sure } from "./checks";
import { PRIOR } from "./mastery";
import { LEARNER } from "./owner";
import schema from "./schema";
import { savePassages } from "./sourceText";
import { leadForNew } from "./teachingSettings";

const { printed, text } = schema.tables.pages.validator.fields;
const { title, kind, firstPage, lastPage } = schema.tables.chapters.validator.fields;
const { name, can } = schema.tables.concepts.validator.fields;
const quote = schema.tables.concepts.validator.fields.quotes.element.fields;
const { items } = schema.tables.positions.validator.fields;

export const uploadUrl = internalMutation({
  args: {},
  returns: v.string(),
  handler: (ctx) => ctx.storage.generateUploadUrl(),
});

/**
 * Adds the sample as if its book had been read, and each of its Chapters started.
 * Returns its Source, for `readText:placeSample`.
 */
export const load = internalMutation({
  args: {
    file: v.id("_storage"),
    name,
    source: v.string(),
    // In the file's order.
    pages: v.array(v.object({ printed, text })),
    chapters: v.array(
      v.object({
        title,
        kind,
        firstPage,
        lastPage,
        concepts: v.optional(
          v.array(
            v.object({
              name,
              can,
              parts: v.array(v.string()),
              page: quote.page,
              words: quote.words,
              pages: quote.pages,
            }),
          ),
        ),
        // From this Chapter's Concepts to those that they need, by their places in the list above. If what is
        // needed is in the list of an earlier Chapter, `chapter` is that one's place in `chapters`.
        links: v.optional(
          v.array(
            v.object({
              concept: v.number(),
              chapter: v.optional(v.number()),
              needs: v.number(),
              reason: v.string(),
              quote: v.string(),
            }),
          ),
        ),
      }),
    ),
  },
  returns: v.id("sources"),
  handler: async (ctx, { file, name, source: sourceName, pages, chapters }) => {
    const owner = LEARNER;
    const project = await ctx.db.insert("projects", { owner, name });
    const source = await ctx.db.insert("sources", {
      owner,
      project,
      name: sourceName,
      kind: "pdf",
      file,
      status: "ready",
      pageCount: pages.length,
      pagesRead: pages.length,
    });
    const done = { owner, project, source, status: "done", attempts: 1 } as const;
    await ctx.db.insert("jobs", { ...done, task: { kind: "find_chapters" } });
    for (const [i, page] of pages.entries()) {
      await ctx.db.insert("pages", { owner, source, n: i + 1, ...page, status: "waiting" });
    }

    const now = Date.now();
    const lead = await leadForNew(ctx, { owner, project });
    const numbered = pages.map((page, i) => ({ n: i + 1, ...page }));
    const idsByChapter = [];
    for (const [n, { concepts, links = [], ...about }] of withSections(chapters, [], numbered).entries()) {
      const { title, firstPage, lastPage } = about;
      const chapter = await ctx.db.insert("chapters", {
        owner,
        source,
        n,
        ...about,
        first: sure(pages[firstPage - 1]).printed,
        last: sure(pages[lastPage - 1]).printed,
        conceptsFound: concepts !== undefined,
      });
      if (!concepts) continue;

      for (let page = firstPage; page <= lastPage; page++) {
        await savePassages(ctx, { owner, project, source, page }, sure(pages[page - 1]).text);
      }
      const ids = [];
      for (const { name, can, parts, ...taught } of concepts) {
        const id = await ctx.db.insert("concepts", {
          owner,
          project,
          name,
          can,
          parts: parts.map((text) => ({ id: crypto.randomUUID(), text })),
          quotes: [{ source, chapter, ...taught }],
          taughtFrom: source,
          status: "not_started",
          estimate: PRIOR,
        });
        ids.push(id);
      }
      idsByChapter[n] = ids;
      for (const { concept, chapter: place = n, needs, ...because } of links) {
        const prerequisite = { concept: sure(idsByChapter[place]?.[needs]) };
        const link = { concept: sure(ids[concept]), prerequisite, ...because };
        await ctx.db.insert("links", { owner, project, ...link, addedBy: "app" });
      }
      await ctx.db.insert("jobs", { ...done, task: { kind: "find_concepts", chapter } });
      // The first Chapter's comes first in the list, where the last used does.
      const usedAt = now - n;
      const [concept] = ids;
      await ctx.db.insert("threads", { owner, project, title, lead, chapter, concept, usedAt });
    }
    return source;
  },
});

export const savePositions = internalMutation({
  args: {
    source: v.id("sources"),
    // The pieces of text on the page, in lists that each fit in one record.
    pages: v.array(v.object({ n: v.number(), positions: v.array(items) })),
  },
  returns: v.null(),
  handler: async (ctx, { source, pages }) => {
    // The sample may have been deleted meanwhile.
    if (!(await ctx.db.get(source))) return null;
    for (const { n: page, positions } of pages) {
      for (const items of positions) await ctx.db.insert("positions", { owner: LEARNER, source, page, items });
    }
    return null;
  },
});
