/**
 * What an Export has besides what the page already reads. The page asks for it piece by piece and makes the zip,
 * because neither one query nor one action could hold a year of messages with their photos.
 */
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { sure } from "./checks";
import { allConceptsOf, inBookOrder, linksOf } from "./concepts";
import { requireOwner, requireProject } from "./owner";
import schema from "./schema";

const MAX_SOURCES = 1000;

const { goal } = schema.tables.projects.validator.fields;
const source = schema.tables.sources.validator.fields;
const concept = schema.tables.concepts.validator.fields;
const link = schema.tables.links.validator.fields;
const { title } = schema.tables.threads.validator.fields;
const { at, entry } = schema.tables.log.validator.fields;

/**
 * A Project's Concept Map. First the Concepts on it in the order of its books, then those that were deleted or merged,
 * because the log is on them too. The links are those on the map.
 */
export const map = query({
  args: { project: v.id("projects") },
  returns: v.object({
    goal,
    sources: v.array(v.object({ _id: v.id("sources"), name: source.name, kind: source.kind, page: source.page })),
    // Those that the Concepts and links name.
    chapters: v.array(v.object({ _id: v.id("chapters"), source: v.id("sources"), title: v.string() })),
    concepts: v.array(
      v.object({
        _id: v.id("concepts"),
        name: concept.name,
        can: concept.can,
        parts: concept.parts,
        status: concept.status,
        estimate: concept.estimate,
        quotes: concept.quotes,
        drafted: concept.drafted,
        fromThread: concept.fromThread,
        deleted: concept.deleted,
        merged: concept.merged,
        split: concept.split,
        unmatched: concept.unmatched,
      }),
    ),
    links: v.array(
      v.object({
        _id: v.id("links"),
        concept: link.concept,
        prerequisite: link.prerequisite,
        reason: link.reason,
        quote: link.quote,
        addedBy: link.addedBy,
        bridge: link.bridge,
      }),
    ),
  }),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const { goal } = sure(await ctx.db.get(project));
    const sources = await ctx.db
      .query("sources")
      .withIndex("by_project", (q) => q.eq("project", project))
      .take(MAX_SOURCES);
    const shown = await inBookOrder(ctx, project);
    const others = (await allConceptsOf(ctx, project)).filter(({ deleted, merged }) => deleted || merged);
    const concepts = [...shown, ...others];
    const links = await linksOf(ctx, project);

    const named = new Set<Id<"chapters">>();
    for (const { quotes } of concepts) for (const { chapter } of quotes) named.add(chapter);
    for (const { prerequisite } of links) if ("chapter" in prerequisite) named.add(prerequisite.chapter);
    const chapters = await Promise.all([...named].map((id) => ctx.db.get(id)));

    return {
      goal,
      sources: sources.map(({ _id, name, kind, page }) => ({ _id, name, kind, page })),
      chapters: chapters.flatMap((one) => (one ? [{ _id: one._id, source: one.source, title: one.title }] : [])),
      concepts: concepts.map(
        ({ _id, name, can, parts, status, estimate, quotes, drafted, fromThread, deleted, merged, split, unmatched }) => ({
          _id, name, can, parts, status, estimate, quotes, drafted, fromThread, deleted, merged, split, unmatched,
        }),
      ),
      links: links.map(({ _id, concept, prerequisite, reason, quote, addedBy, bridge }) => ({
        _id, concept, prerequisite, reason, quote, addedBy, bridge,
      })),
    };
  },
});

/**
 * All of a Project's Threads, also more than the page lists. The one written in longest ago comes first, so one that
 * is written in meanwhile can come twice but is never left out.
 */
export const threads = query({
  args: { project: v.id("projects"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ _id: v.id("threads"), title, startedAt: v.number(), isReview: v.boolean() }),
  ),
  handler: async (ctx, { project, paginationOpts }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const result = await ctx.db
      .query("threads")
      .withIndex("by_project", (q) => q.eq("project", project))
      .paginate(paginationOpts);
    const page = result.page.map(({ _id, title, _creationTime, review }) => ({
      _id,
      title,
      startedAt: _creationTime,
      isReview: review !== undefined,
    }));
    return { ...result, page };
  },
});

/** A Project's log as it is kept, oldest entry first. The refits of the estimate aren't in it, because they go by every Project. */
export const log = query({
  args: { project: v.id("projects"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ _id: v.id("log"), at, concept: v.optional(v.id("concepts")), entry }),
  ),
  handler: async (ctx, { project, paginationOpts }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const result = await ctx.db
      .query("log")
      .withIndex("by_project", (q) => q.eq("project", project))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(({ _id, at, concept, entry }) => ({ _id, at, concept, entry })) };
  },
});
