import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { linkKey } from "./bridges";
import { chaptersOf } from "./chapters";
import { conceptsJob, findingState, problemOf, repeatJob, FINDING_STATES } from "./jobs";
import { pageWith } from "./chapterConcepts";
import { sure } from "./checks";
import { conceptNow, mergesIn } from "./merges";
import { requireChapter, requireOwner, requireProject, requireThread } from "./owner";
import { bestText } from "./pageReading";
import schema, { problem } from "./schema";

// A whole book has about 130.
const MAX_CONCEPTS = 2000;
export const MAX_LINKS = 8000;

const { name, can, status, parts, reviewDates, drafted, fromThread } = schema.tables.concepts.validator.fields;
const { title, firstPage } = schema.tables.chapters.validator.fields;

/** What a Concept needs that isn't on the map yet: an idea from a section of the book. */
export const ahead = v.object({ idea: v.string(), section: v.string() });

/** A Project's Concepts in the order of its books and its goal, with what each needs and leads to. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(
    v.object({
      _id: v.id("concepts"),
      // The one it was found in first, unless it was drafted.
      chapter: v.optional(v.id("chapters")),
      drafted,
      fromThread,
      // Those that teach it too, in the order they were started.
      alsoIn: v.array(v.id("chapters")),
      name,
      can,
      status,
      parts,
      reviewDates,
      needs: v.array(v.id("concepts")),
      needsAhead: v.array(ahead),
      leadsTo: v.array(v.id("concepts")),
    }),
  ),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const links = await linksOf(ctx, project);
    return (await inBookOrder(ctx, project)).map(({ _id, name, can, status, parts, reviewDates, quotes, drafted, fromThread }) => {
      const needed = links.filter(({ concept }) => concept === _id).map((link) => link.prerequisite);
      const chapter = foundIn({ quotes, drafted });
      const alsoIn = [...new Set(quotes.map((quote) => quote.chapter))].filter((one) => one !== chapter);
      return {
        _id,
        chapter,
        drafted,
        fromThread,
        alsoIn,
        name,
        can,
        status,
        parts,
        reviewDates,
        needs: needed.flatMap((one) => ("concept" in one ? [one.concept] : [])),
        needsAhead: needed.flatMap((one) =>
          "section" in one ? [{ idea: one.idea, section: one.section }] : [],
        ),
        leadsTo: links.flatMap(({ concept, prerequisite }) =>
          "concept" in prerequisite && prerequisite.concept === _id ? [concept] : [],
        ),
      };
    });
  },
});

/**
 * The Concepts of one Chapter are saved in its order, so only the Chapters need sorting, and one that was split off
 * another goes after it. Those drafted for the Learner's goal or from a Thread stay together, among the Sources by when the first was made,
 * and each comes after those of them that it needs.
 */
export async function inBookOrder(ctx: QueryCtx, project: Id<"projects">) {
  const concepts = await conceptsOf(ctx, project);
  const ids = [...new Set(concepts.flatMap((one) => foundIn(one) ?? []))];
  const chapters = await Promise.all(
    ids.map(async (id) => {
      const { source, n } = sure(await ctx.db.get(id));
      return { id, n, added: sure(await ctx.db.get(source))._creationTime };
    }),
  );
  const drafted = concepts.find((one) => one.drafted);
  const groups = [...chapters, ...(drafted ? [{ id: GOAL, n: 0, added: drafted._creationTime }] : [])];
  const order = groups.sort((a, b) => a.added - b.added || a.n - b.n).map(({ id }) => id);
  const place = (one: Doc<"concepts">) => {
    const group = one.drafted ? GOAL : foundIn(one);
    return group ? order.indexOf(group) : Infinity;
  };
  const links = drafted ? await linksOf(ctx, project) : [];
  const inOrder = [...Map.groupBy(concepts, place)]
    .sort(([a], [b]) => a - b)
    .flatMap(([, some]) => (some[0]?.drafted ? neededFirst(some, links) : some));
  const listed: Doc<"concepts">[] = [];
  for (const one of inOrder) {
    const from = one.split ? listed.findIndex(({ _id }) => _id === one.split?.from) : -1;
    listed.splice(from < 0 ? listed.length : from + 1, 0, one);
  }
  return listed;
}

/** Moves each of these Concepts behind those that it needs, and otherwise leaves their order. */
function neededFirst(some: Doc<"concepts">[], links: Doc<"links">[]) {
  const placed = new Set<Doc<"concepts">>();
  const seen = new Set<Id<"concepts">>();
  const put = (one: Doc<"concepts">) => {
    if (seen.has(one._id)) return;
    seen.add(one._id);
    const needed = new Set(links.flatMap(({ concept, prerequisite }) => (concept === one._id && "concept" in prerequisite ? [prerequisite.concept] : [])));
    for (const other of some) if (needed.has(other._id)) put(other);
    placed.add(one);
  };
  some.forEach(put);
  return [...placed];
}

// In place of a Chapter.
const GOAL = "goal";

/** The Chapter that a Concept was found in first. One that was drafted for a goal was there before any Chapter. */
export function foundIn({ drafted, quotes }: Pick<Doc<"concepts">, "drafted" | "quotes">) {
  return drafted ? undefined : quotes[0]?.chapter;
}

/** The Learner's deleted Concepts, in the order they were found. */
export const deleted = query({
  args: { project: v.id("projects") },
  returns: v.array(v.object({ _id: v.id("concepts"), name })),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    return (await deletedOf(ctx, project)).map(({ _id, name }) => ({ _id, name }));
  },
});

/** The Concepts on the map. Whatever the Learner or the tutor sees goes by these. */
export function conceptsOf(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("concepts")
    .withIndex("by_shown", (q) => q.eq("project", project).eq("merged.into", undefined).eq("deleted", undefined))
    .take(MAX_CONCEPTS);
}

/** This Concept, unless it is deleted. A merged one is, if the one that it is part of now is. */
export async function conceptOnMap(ctx: QueryCtx, id?: Id<"concepts">) {
  const concept = id && (await ctx.db.get(id));
  return concept && !(await conceptNow(ctx, concept)).deleted ? concept : null;
}

export function deletedOf(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("concepts")
    .withIndex("by_shown", (q) => q.eq("project", project).eq("merged.into", undefined).eq("deleted", true))
    .take(MAX_CONCEPTS);
}

/** Also the deleted and the merged ones, all in the order they were found, which neither changes. */
export function allConceptsOf(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("concepts")
    .withIndex("by_project", (q) => q.eq("project", project))
    .take(MAX_CONCEPTS);
}

/**
 * The links on the map, each once. Concepts that were merged can have had the same one. What the Learner
 * said there wins over the app.
 */
export async function linksOf(ctx: QueryCtx, project: Id<"projects">) {
  const links = await linksBetweenShown(ctx, project);
  const removed = new Set(links.filter(({ gone }) => gone === "removed").map(linkKey));
  const live = links.filter((link) => !link.gone && !(link.addedBy === "app" && removed.has(linkKey(link))));
  const byLearner = live.toSorted((a, b) => Number(b.addedBy === "learner") - Number(a.addedBy === "learner"));
  const shown = new Set([...Map.groupBy(byLearner, linkKey).values()].map(([first]) => sure(first)._id));
  return live.filter(({ _id }) => shown.has(_id));
}

export async function deletedIds(ctx: QueryCtx, project: Id<"projects">) {
  return new Set((await deletedOf(ctx, project)).map(({ _id }) => _id));
}

/** Whether neither end of a link is deleted. */
export function isShown({ concept, prerequisite }: Pick<Doc<"links">, "concept" | "prerequisite">, deleted: Set<Id<"concepts">>) {
  return !deleted.has(concept) && !("concept" in prerequisite && deleted.has(prerequisite.concept));
}

/** Those of no deleted Concept, also if they are gone and may come back. */
export async function linksBetweenShown(ctx: QueryCtx, project: Id<"projects">) {
  const deleted = await deletedIds(ctx, project);
  return (await allLinksOf(ctx, project)).filter((link) => isShown(link, deleted));
}

/**
 * Also those that are gone, and those of deleted Concepts. Each has the ends that it has now that
 * Concepts were merged, and one between two that are the same Concept now is left out.
 */
export async function allLinksOf(ctx: QueryCtx, project: Id<"projects">) {
  const links = await savedLinksOf(ctx, project);
  const { isAnyMerged, conceptNow } = await mergesIn(ctx, project);
  if (!isAnyMerged) return links;
  return links.flatMap((link) => {
    const concept = conceptNow(link.concept);
    if (!("concept" in link.prerequisite)) return [{ ...link, concept }];
    const needed = conceptNow(link.prerequisite.concept);
    return needed === concept ? [] : [{ ...link, concept, prerequisite: { concept: needed } }];
  });
}

/** Every link with the ends that it was saved with. */
export function savedLinksOf(ctx: QueryCtx, project: Id<"projects">) {
  return ctx.db
    .query("links")
    .withIndex("by_project", (q) => q.eq("project", project))
    .take(MAX_LINKS);
}

/** Those that lead to another Concept, not to an idea. Oldest first, if the links are. */
export function betweenConcepts(links: Doc<"links">[]) {
  return links.flatMap(({ prerequisite, ...link }) =>
    "concept" in prerequisite ? [{ ...link, prerequisite: prerequisite.concept }] : [],
  );
}

/**
 * How far finding the Concepts has got for a Thread that was started from a
 * Chapter, how many of them are new on the map, and how many matched one that was
 * there. Null for any other Thread. While it waits, for the reason given, it is
 * tried again by itself. After "not_found" it isn't.
 */
export const progress = query({
  args: { thread: v.id("threads") },
  returns: v.union(
    v.null(),
    v.object({
      state: findingState,
      problem: v.optional(problem),
      chapter: v.id("chapters"),
      source: v.id("sources"),
      title,
      firstPage,
      added: v.number(),
      matched: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, args.thread);
    const chapter = thread.chapter && (await ctx.db.get(thread.chapter));
    const job = chapter && (await conceptsJob(ctx, chapter._id));
    if (!job) return null;
    const concepts = await conceptsOf(ctx, thread.project);
    // One that was added from a Thread since cites the Chapter, and wasn't there for it to match.
    const isSince = ({ fromThread, _creationTime }: Doc<"concepts">) => fromThread === true && _creationTime > job._creationTime;
    const taught = concepts.filter((one) => one.quotes.some((quote) => quote.chapter === chapter._id) && !isSince(one));
    const added = taught.filter((one) => foundIn(one) === chapter._id).length;
    return {
      state: FINDING_STATES[job.status],
      problem: problemOf(job),
      chapter: chapter._id,
      source: chapter.source,
      title: chapter.title,
      firstPage: chapter.firstPage,
      added,
      matched: taught.length - added,
    };
  },
});

/** Looks for a started Chapter's Concepts now, if that failed or waits. */
export const find = mutation({
  args: { chapter: v.id("chapters") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id } = await requireChapter(ctx, owner, args.chapter);
    const job = await conceptsJob(ctx, _id);
    if (!job) {
      throw new ConvexError({ code: "NOT_STARTED", message: "This chapter hasn't been started." });
    }
    if (job.status === "paused" || job.status === "failed") await repeatJob(ctx, job);
    return null;
  },
});

/**
 * Looks for the Concepts' quotes again that may stand on a page now that it has new text. One that was found
 * before keeps its page, because the words did stand there. Copies on merged Concepts have to stay the same as each other.
 */
export async function findQuotesAgain(
  ctx: MutationCtx,
  { project, source }: { project: Id<"projects">; source: Id<"sources"> },
  page: number,
) {
  const chapters = (await chaptersOf(ctx, source)).filter(({ firstPage, lastPage }) => firstPage <= page && page <= lastPage);
  const chapterOf = (quote: Doc<"concepts">["quotes"][number]) =>
    quote.page === undefined ? chapters.find(({ _id }) => _id === quote.chapter) : undefined;
  const concerned = (await allConceptsOf(ctx, project)).filter(({ quotes }) => quotes.some(chapterOf));
  // The pages beside it may be being saved too, and then Convex would have to repeat one of the two.
  if (concerned.length === 0) return;
  // A quote may run on from the page before, or to the page after.
  const near = await ctx.db
    .query("pages")
    .withIndex("by_source", (q) => q.eq("source", source).gte("n", page - 1).lte("n", page + 1))
    .collect();
  const pages = near.map(({ n, printed, ...texts }) => ({ n, printed, ...bestText(texts) }));
  for (const { _id, quotes } of concerned) {
    const found = quotes.map((quote) => {
      const chapter = chapterOf(quote);
      if (!chapter) return quote;
      const inChapter = pages.filter(({ n }) => chapter.firstPage <= n && n <= chapter.lastPage);
      const now = pageWith(quote.words, inChapter, quote.pages);
      return now === undefined ? quote : { ...quote, page: now };
    });
    if (found.some((quote, i) => quote !== quotes[i])) await ctx.db.patch(_id, { quotes: found });
  }
}
