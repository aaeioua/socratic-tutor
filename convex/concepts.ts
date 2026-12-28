import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { bridge, clearBridges, ideaKey, linkKey } from "./bridges";
import { chaptersOf } from "./chapters";
import {
  attempt,
  conceptsJob,
  endJob,
  forgetFirstReplies,
  goOnFrom,
  problemOf,
  putOff as putJobOff,
  repeatJob,
  requireAttempt,
  pauseBook,
  startedAt,
} from "./jobs";
import { pageWith } from "./chapterConcepts";
import { sure } from "./checks";
import type { Attempt } from "./jobs";
import { isSame, linkCheck } from "./loops";
import type { Link } from "./loops";
import { PRIOR } from "./mastery";
import { conceptNow, keptApartFrom, mergesIn, withHolders } from "./merges";
import { requireChapter, requireOwner, requireProject, requireThread } from "./owner";
import { bestText } from "./pageReading";
import schema, { problem } from "./schema";
import { withQuotes } from "./taughtFrom";

// A whole book has about 130.
const MAX_CONCEPTS = 2000;
const MAX_LINKS = 8000;

const { name, can, status, parts, reviewDates } = schema.tables.concepts.validator.fields;
const { title, kind, firstPage, lastPage } = schema.tables.chapters.validator.fields;

/** What a Concept needs that isn't on the map yet: an idea from a section of the book. */
const ahead = v.object({ idea: v.string(), section: v.string() });

/** A Project's Concepts in the order of its books, with what each needs and leads to. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(
    v.object({
      _id: v.id("concepts"),
      // The one it was found in first.
      chapter: v.optional(v.id("chapters")),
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
    return (await inBookOrder(ctx, project)).map(({ _id, name, can, status, parts, reviewDates, quotes }) => {
      const needed = links.filter(({ concept }) => concept === _id).map((link) => link.prerequisite);
      const [chapter, ...alsoIn] = new Set(quotes.map((quote) => quote.chapter));
      return {
        _id,
        chapter,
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

/** The Concepts of one Chapter are saved in its order, so only the Chapters need sorting, and one that was split off another goes after it. */
export async function inBookOrder(ctx: QueryCtx, project: Id<"projects">) {
  const concepts = await conceptsOf(ctx, project);
  const ids = [...new Set(concepts.flatMap(({ quotes }) => quotes[0]?.chapter ?? []))];
  const chapters = await Promise.all(
    ids.map(async (id) => {
      const { source, n } = sure(await ctx.db.get(id));
      return { id, n, added: sure(await ctx.db.get(source))._creationTime };
    }),
  );
  const order = chapters.sort((a, b) => a.added - b.added || a.n - b.n).map(({ id }) => id);
  const place = ({ quotes: [first] }: Doc<"concepts">) => (first ? order.indexOf(first.chapter) : Infinity);
  const inOrder = [...Map.groupBy(concepts, place)].sort(([a], [b]) => a - b).flatMap(([, some]) => some);
  const listed: Doc<"concepts">[] = [];
  for (const one of inOrder) {
    const from = one.split ? listed.findIndex(({ _id }) => _id === one.split?.from) : -1;
    listed.splice(from < 0 ? listed.length : from + 1, 0, one);
  }
  return listed;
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

/** The links that need an idea from a Chapter, also those that are gone, until its Concepts are found. */
function waitingFor(ctx: QueryCtx, chapter: Id<"chapters">) {
  return ctx.db
    .query("links")
    .withIndex("by_chapter", (q) => q.eq("prerequisite.chapter", chapter))
    .take(MAX_LINKS);
}

/** The ideas that links wait for, each once. */
function ideasIn(links: Doc<"links">[]) {
  const ideas = links.flatMap(({ _id, prerequisite }) => ("idea" in prerequisite ? [{ _id, ...prerequisite }] : []));
  const same = Map.groupBy(ideas, ideaKey);
  return [...same.values()].map((some) => ({
    idea: sure(some[0]).idea,
    section: sure(some[0]).section,
    links: some.map(({ _id }) => _id),
  }));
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
      state: v.union(
        v.literal("queued"),
        v.literal("finding"),
        v.literal("waiting"),
        v.literal("found"),
        v.literal("not_found"),
      ),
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
    const states = {
      waiting: "queued",
      running: "finding",
      paused: "waiting",
      done: "found",
      failed: "not_found",
    } as const;
    const concepts = await conceptsOf(ctx, thread.project);
    const taught = concepts.filter(({ quotes }) => quotes.some((quote) => quote.chapter === chapter._id));
    const added = taught.filter(({ quotes }) => quotes[0]?.chapter === chapter._id).length;
    return {
      state: states[job.status],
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
      throw new ConvexError({ code: "NOT_STARTED", message: "This Chapter hasn't been started." });
    }
    if (job.status === "paused" || job.status === "failed") await repeatJob(ctx, job);
    return null;
  },
});

const chapterFields = { _id: v.id("chapters"), title, kind, firstPage, lastPage };

/**
 * What a job needs to know: the Chapter and its book, the Concepts on the map with the deleted
 * and merged ones, so that those aren't made anew, the ideas that wait for this Chapter, and
 * what earlier tries have got done. The first reply gives a Concept by its place among these,
 * which stays the same when one is deleted, merged or brought back.
 */
export const work = internalQuery({
  args: attempt,
  returns: v.object({
    chapter: v.id("chapters"),
    book: v.array(v.object(chapterFields)),
    file: v.id("_storage"),
    pageCount: v.number(),
    map: v.array(v.object({ _id: v.id("concepts"), name, can, parts: v.array(v.string()) })),
    waiting: v.array(v.object({ ...ahead.fields, links: v.array(v.id("links")) })),
    firstReply: v.optional(v.string()),
    fromPage: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const { project, source: id, chapter, firstReply, fromPage } = await requireWork(ctx, args);
    const { file, pageCount } = sure(await ctx.db.get(id));
    const book = await chaptersOf(ctx, id);
    const map = await allConceptsOf(ctx, project);
    return {
      chapter,
      book: book.map(({ _id, title, kind, firstPage, lastPage }) => ({
        _id,
        title,
        kind,
        firstPage,
        lastPage,
      })),
      file,
      pageCount: sure(pageCount),
      map: map.map(({ _id, name, can, parts }) => ({ _id, name, can, parts: parts.map(({ text }) => text) })),
      waiting: ideasIn(await waitingFor(ctx, chapter)),
      firstReply,
      fromPage,
    };
  },
});

/** Keeps the reply to the first request, in case the second one fails. */
export const keepFirstReply = internalMutation({
  args: { ...attempt.fields, firstReply: v.string() },
  returns: v.null(),
  handler: async (ctx, { firstReply, ...args }) => {
    const { _id } = await requireAttempt(ctx, args);
    await ctx.db.patch(_id, { firstReply });
    return null;
  },
});

export const putOff = internalMutation({
  args: { ...attempt.fields, problem, broken: v.boolean(), nearLimit: v.optional(problem) },
  returns: v.null(),
  handler: async (ctx, { problem, broken, nearLimit, ...args }) => {
    await putJobOff(ctx, await requireAttempt(ctx, args), { problem, broken }, nearLimit);
    return null;
  },
});

const because = { reason: v.string(), quote: v.string() };
// A new Concept is given by its place in the list, because it has no ID yet.
const end = v.union(v.number(), v.id("concepts"));

// Where the Chapter teaches a Concept.
const taught = { words: v.string(), page: v.optional(v.number()), pages: v.array(v.number()) };

/**
 * Puts a Chapter's new Concepts on the map and attaches its pages to the matched
 * ones, all at once. A deleted one that it teaches stays deleted, and what it says of one that
 * was merged goes to the one that this is part of now too. What it says of one that the Learner said
 * isn't the same goes to its own version of that. After a stretch of a long Chapter, the job goes on from the page given as `next`.
 */
export const finish = internalMutation({
  args: {
    ...attempt.fields,
    matched: v.array(v.object({ concept: v.id("concepts"), ...taught })),
    concepts: v.array(v.object({ name, can, parts: v.array(v.string()), ...taught })),
    links: v.array(v.object({ concept: end, prerequisite: end, ...because })),
    earlier: v.array(v.object({ concept: v.number(), ...because, chapter: v.id("chapters"), ...ahead.fields })),
    reliedOn: v.array(v.object({ links: v.array(v.id("links")), concept: end })),
    next: v.optional(v.number()),
    // Why Chapters that the Learner didn't start should wait, if they should.
    nearLimit: v.optional(problem),
  },
  returns: v.null(),
  handler: async (ctx, { matched, concepts, links, earlier, reliedOn, next, nearLimit, ...args }) => {
    const job = await requireWork(ctx, args);
    const { owner, project, source, chapter } = job;

    const versionOf = await keptApartFrom(ctx, project, chapter);
    const taken = new Map(matched.flatMap(({ concept }) => {
      const version = versionOf(concept);
      return version ? [[concept, version] as const] : [];
    }));
    const meant = (id: Id<"concepts">) => taken.get(id) ?? id;
    // Each version is taught once, also if the model matched the version itself too, or a half of the old one.
    const seen = new Set(matched.flatMap(({ concept }) => (taken.has(concept) ? [] : [concept])));
    const teaches = matched.filter(({ concept }) => {
      const version = taken.get(concept);
      if (!version) return true;
      const isFirst = !seen.has(version);
      seen.add(version);
      return isFirst;
    });
    for (const { concept: said, ...taught } of teaches) {
      const concept = meant(said);
      for (const holder of await withHolders(ctx, concept)) {
        const { _id, quotes, taughtFrom } = holder;
        const others = await Promise.all(quotes.map((quote) => conceptsJob(ctx, quote.chapter)));
        // A Chapter that was put off can be done after one that was started later.
        const isLatest = others.every((other) => (startedAt(other) ?? 0) <= (startedAt(job) ?? 0));
        await ctx.db.patch(_id, {
          // The first quote says which Chapter it was found in, so this one goes last.
          ...withQuotes(holder, [...quotes, { source, chapter, ...taught }]),
          // What was merged into another is still taught from its own Source there.
          taughtFrom: isLatest && _id === concept ? source : taughtFrom,
          // A Thread was told that there are none.
          ...(quotes.length === 0 && { pagesChangedAt: Date.now() }),
        });
      }
    }
    const ids: Id<"concepts">[] = [];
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

    const idOf = (one: Infer<typeof end>) => (typeof one === "number" ? sure(ids[one]) : meant(one));
    const add = (link: Pick<Doc<"links">, "concept" | "prerequisite" | "reason" | "quote">) =>
      ctx.db.insert("links", { owner, project, ...link, addedBy: "app", givenBy: chapter });
    // They are made again at the end, from what this Chapter adds to the links that they stand for.
    await clearBridges(ctx, project);
    const waiting = await waitingFor(ctx, chapter);
    const foundFor = foundForLinks(
      waiting,
      reliedOn.map(({ links, concept }) => ({ links, concept: idOf(concept) })),
    );
    const { conceptNow } = await mergesIn(ctx, project);
    const now = ({ concept, prerequisite }: Link) => ({ concept: conceptNow(concept), prerequisite: conceptNow(prerequisite) });
    // One that the Learner removed gets its Concept too. So it isn't added again, and can still be brought back.
    for (const { _id, concept } of waiting.filter(({ gone }) => gone)) {
      const found = foundFor.get(_id);
      if (found && found !== concept) {
        await ctx.db.patch(_id, { prerequisite: { concept: found }, givenBy: chapter });
        // An earlier stretch may have added it before it was known to be the same.
        for (const one of betweenConcepts(await allLinksOf(ctx, project)).filter(({ gone }) => !gone)) {
          const isFromHere = one.addedBy === "app" && one._creationTime > job._creationTime;
          if (isFromHere && isSame(one, now({ concept, prerequisite: found }))) await ctx.db.delete(one._id);
        }
      } else if (found || next === undefined) await ctx.db.delete(_id);
    }
    const all = betweenConcepts(await allLinksOf(ctx, project));
    const saved: Link[] = betweenConcepts(await savedLinksOf(ctx, project));
    // Only because Concepts were merged does it say what another link does, or lead back to where it is from.
    const isRepeatByMerge = (link: Link) =>
      link.concept !== link.prerequisite &&
      !saved.some((one) => isSame(one, link)) &&
      (now(link).concept === now(link).prerequisite || saved.some((one) => isSame(now(one), now(link))));
    const mayJoin = linkCheck(
      all.filter(({ gone }) => !gone),
      all.filter(({ gone }) => gone === "removed"),
    );
    for (const { _id, concept } of waiting.filter(({ gone }) => !gone)) {
      const found = foundFor.get(_id);
      const link = found && { concept, prerequisite: found };
      if (link && mayJoin(now(link))) await ctx.db.patch(_id, { prerequisite: { concept: found }, givenBy: chapter });
      // It is wanted again once the merge is undone.
      else if (link && isRepeatByMerge(link)) await ctx.db.patch(_id, { prerequisite: { concept: found }, givenBy: chapter, gone: "dropped" });
      // One that no Concept was found for may belong to the rest of the Chapter.
      else if (found || next === undefined) await ctx.db.delete(_id);
      if (link) saved.push(link);
    }
    for (const link of links) {
      const [concept, needed] = [idOf(link.concept), idOf(link.prerequisite)];
      if (mayJoin(now({ concept, prerequisite: needed }))) await add({ ...link, concept, prerequisite: { concept: needed } });
    }
    for (const { concept, chapter, section, idea, ...because } of earlier) {
      // Which of the Concepts found in a Chapter it is can't be told here.
      if (sure(await ctx.db.get(chapter)).conceptsFound) continue;
      await add({ concept: sure(ids[concept]), prerequisite: { chapter, section, idea }, ...because });
    }

    await bridge(ctx, project);

    await forgetFirstReplies(ctx, project);
    if (next !== undefined) await goOnFrom(ctx, job, next, nearLimit);
    else {
      await ctx.db.patch(chapter, { conceptsFound: true });
      if (nearLimit) await pauseBook(ctx, nearLimit);
      await endJob(ctx, job);
    }
    return null;
  },
});

/**
 * The Concept that each waiting link turned out to need. Deleting a Concept may have added links
 * since the model was asked, so those go by the others with the same idea.
 */
function foundForLinks(waiting: Doc<"links">[], reliedOn: { links: Id<"links">[]; concept: Id<"concepts"> }[]) {
  const asked = new Map(reliedOn.flatMap(({ links, concept }) => links.map((id) => [id, concept])));
  const keyed = waiting.flatMap(({ _id, prerequisite }) => ("idea" in prerequisite ? [{ _id, key: ideaKey(prerequisite) }] : []));
  const byIdea = new Map(
    keyed.flatMap(({ _id, key }) => {
      const concept = asked.get(_id);
      return concept ? [[key, concept]] : [];
    }),
  );
  return new Map(keyed.map(({ _id, key }) => [_id, byIdea.get(key)]));
}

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

/** The job of this try, with its Chapter. */
async function requireWork(ctx: QueryCtx, args: Attempt) {
  const job = await requireAttempt(ctx, args);
  if (job.task.kind !== "find_concepts") throw new Error("This job doesn't look for Concepts.");
  return { ...job, chapter: job.task.chapter };
}
