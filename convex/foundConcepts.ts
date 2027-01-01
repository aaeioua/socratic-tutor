/**
 * What a job that looks for a Chapter's Concepts reads from the map, and what it puts there. The requests to the
 * model are in findConcepts.ts. Nothing else needs this, so it can build on all that changes the map.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { bridge, clearBridges, ideaKey } from "./bridges";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import { ahead, allConceptsOf, allLinksOf, betweenConcepts, MAX_LINKS, savedLinksOf } from "./concepts";
import { attachPages, removeUnfound, taughtIn } from "./findAgain";
import { attempt, endJob, forgetFirstReplies, goOnFrom, pauseBook, putOff as putJobOff, requireAttempt } from "./jobs";
import type { Attempt } from "./jobs";
import { isSame, linkCheck } from "./loops";
import type { Link } from "./loops";
import { PRIOR } from "./mastery";
import { keptApartFrom, mergesIn } from "./merges";
import schema, { foundInChapter, problem } from "./schema";

const { name, can } = schema.tables.concepts.validator.fields;
const { title, kind, firstPage, lastPage } = schema.tables.chapters.validator.fields;

/** A new Concept that an earlier stretch of a Chapter found and that isn't on the map yet, by its place among those. */
const staged = v.object({ staged: v.number() });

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
    kind: schema.tables.sources.validator.fields.kind,
    pageCount: v.number(),
    map: v.array(v.object({ _id: v.union(v.id("concepts"), staged), name, can, parts: v.array(v.string()) })),
    waiting: v.array(v.object({ ...ahead.fields, links: v.array(v.id("links")) })),
    firstReply: v.optional(v.string()),
    firstReplyTo: v.optional(v.number()),
    fromPage: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const { project, source: id, chapter, firstReply, firstReplyTo, fromPage, found } = await requireWork(ctx, args);
    const { file, kind, pageCount } = sure(await ctx.db.get(id));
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
      kind,
      pageCount: sure(pageCount),
      map: [
        // First, because the Learner can make another Concept meanwhile, and that comes last.
        ...(found?.concepts ?? []).map(({ name, can, parts }, i) => ({ _id: { staged: i }, name, can, parts })),
        ...map.map(({ _id, name, can, parts }) => ({ _id, name, can, parts: parts.map(({ text }) => text) })),
      ],
      waiting: ideasIn(await waitingFor(ctx, chapter)),
      firstReply,
      firstReplyTo,
      fromPage,
    };
  },
});

/** Keeps the reply to the first request, in case the second one fails. */
export const keepFirstReply = internalMutation({
  args: { ...attempt.fields, firstReply: v.string(), lastPage: v.number() },
  returns: v.null(),
  handler: async (ctx, { firstReply, lastPage, ...args }) => {
    const { _id } = await requireAttempt(ctx, args);
    await ctx.db.patch(_id, { firstReply, firstReplyTo: lastPage });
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

type Found = Infer<typeof foundInChapter>;

const { matched, concepts, links, earlier, reliedOn } = foundInChapter.fields;
const end = v.union(...links.element.fields.concept.members, staged);
/** The same as a model's reply gives it, which can also speak of what earlier stretches found that isn't on the map yet. */
const foundInReply = {
  matched: v.array(matched.element.omit("concept").extend({ concept: end })),
  concepts,
  links: v.array(links.element.omit("concept", "prerequisite").extend({ concept: end, prerequisite: end })),
  earlier,
  reliedOn: v.array(reliedOn.element.omit("concept").extend({ concept: end })),
};

/**
 * Puts a Chapter's new Concepts on the map and attaches its pages to the matched
 * ones, all at once. A deleted one that it teaches stays deleted, and what it says of one that
 * was merged goes to the one that this is part of now too. What it says of one that the Learner said
 * isn't the same goes to its own version of that. After a stretch of a long Chapter, the job goes on from the page given as `next`.
 *
 * If the Chapter was looked through again, nothing changes until its last stretch is done. Then its untouched Concepts
 * that weren't found again go.
 */
export const finish = internalMutation({
  args: {
    ...attempt.fields,
    ...foundInReply,
    next: v.optional(v.number()),
    // Why Chapters that the Learner didn't start should wait, if they should.
    nearLimit: v.optional(problem),
  },
  returns: v.null(),
  handler: async (ctx, { job: id, attempt, next, nearLimit, ...reply }) => {
    const job = await requireWork(ctx, { job: id, attempt });
    const { owner, project, source, chapter, isAgain } = job;

    const versionOf = await keptApartFrom(ctx, project, chapter);
    const found = withVersions(joined(job.found, reply), versionOf, job.found?.matched.length ?? 0);
    if (isAgain && next !== undefined) {
      await ctx.db.patch(job._id, { found, firstReply: undefined });
      await goOnFrom(ctx, job, next, nearLimit);
      return null;
    }

    const { concepts, links, earlier, reliedOn } = found;
    const matched = found.matched.flatMap(({ concept, ...taught }) => (typeof concept === "number" ? [] : [{ concept, ...taught }]));
    const had = (await taughtIn(ctx, { project, chapter })).length;
    await attachPages(ctx, { project, source, chapter, isAgain }, matched);
    const gone = isAgain ? await removeUnfound(ctx, { project, chapter }, matched.map(({ concept }) => concept)) : new Set();
    const ids: Id<"concepts">[] = [];
    for (const [i, { name, can, parts, ...taught }] of concepts.entries()) {
      const later = found.matched.flatMap(({ concept, ...taught }) => (concept === i ? [taught] : []));
      const id = await ctx.db.insert("concepts", {
        owner,
        project,
        name,
        can,
        parts: parts.map((text) => ({ id: crypto.randomUUID(), text })),
        quotes: [taught, ...later].map((one) => ({ source, chapter, ...one })),
        taughtFrom: source,
        status: "not_started",
        estimate: PRIOR,
      });
      ids.push(id);
    }

    const idOf = (one: Found["links"][number]["concept"]) => (typeof one === "number" ? sure(ids[one]) : one);
    const add = (link: Pick<Doc<"links">, "concept" | "prerequisite" | "reason" | "quote">) =>
      ctx.db.insert("links", { owner, project, ...link, addedBy: "app", givenBy: chapter });
    // They are made again at the end, from what this Chapter adds to the links that they stand for.
    await clearBridges(ctx, project);
    const waiting = await waitingFor(ctx, chapter);
    const foundFor = foundForLinks(
      waiting,
      reliedOn.map(({ links, concept }) => ({ links, concept: idOf(concept) })).filter(({ concept }) => !gone.has(concept)),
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
      if (gone.has(concept) || gone.has(needed)) continue;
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
      if (isAgain) await ctx.db.patch(job._id, { outcome: { added: ids.length, stayed: had - gone.size, went: gone.size } });
      if (nearLimit) await pauseBook(ctx, job, nearLimit);
      await endJob(ctx, job);
    }
    return null;
  },
});

/** What the stretches of a Chapter have found so far, with the reply to the next. An idea belongs to the Concept that was said first. */
function joined(before: Found | undefined, { matched, concepts, links, earlier, reliedOn }: Infer<ReturnType<typeof v.object<typeof foundInReply>>>): Found {
  const first = before?.concepts.length ?? 0;
  const at = (one: Infer<typeof end>) => (typeof one === "number" ? first + one : typeof one === "object" ? one.staged : one);
  return {
    matched: [...(before?.matched ?? []), ...matched.map((one) => ({ ...one, concept: at(one.concept) }))],
    concepts: [...(before?.concepts ?? []), ...concepts],
    links: [...(before?.links ?? []), ...links.map((one) => ({ ...one, concept: at(one.concept), prerequisite: at(one.prerequisite) }))],
    earlier: [...(before?.earlier ?? []), ...earlier.map((one) => ({ ...one, concept: first + one.concept }))],
    reliedOn: [...reliedOn.map((one) => ({ ...one, concept: at(one.concept) })), ...(before?.reliedOn ?? [])],
  };
}

/**
 * Has what a Chapter says of a Concept that the Learner said isn't the same go to its own version of that. So many
 * of the matches are from the stretches before the last.
 */
function withVersions(found: Found, versionOf: Awaited<ReturnType<typeof keptApartFrom>>, before: number): Found {
  type End = Found["matched"][number]["concept"];
  const taken = new Map<End, Id<"concepts">>(found.matched.flatMap(({ concept }) => {
    const version = typeof concept === "number" ? undefined : versionOf(concept);
    return version ? [[concept, version] as const] : [];
  }));
  const meant = (one: End) => taken.get(one) ?? one;
  // Each stretch teaches a version once, also if the model matched the version itself too, or a half of the old one.
  const matched = [found.matched.slice(0, before), found.matched.slice(before)].flatMap((some) => {
    const seen = new Set(some.flatMap(({ concept }) => (taken.has(concept) ? [] : [concept])));
    return some.filter(({ concept }) => {
      const version = taken.get(concept);
      if (!version) return true;
      const isFirst = !seen.has(version);
      seen.add(version);
      return isFirst;
    });
  });
  return {
    ...found,
    matched: matched.map((one) => ({ ...one, concept: meant(one.concept) })),
    links: found.links.map((one) => ({ ...one, concept: meant(one.concept), prerequisite: meant(one.prerequisite) })),
    reliedOn: found.reliedOn.map((one) => ({ ...one, concept: meant(one.concept) })),
  };
}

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

/** The job of this try, with its Chapter. */
async function requireWork(ctx: QueryCtx, args: Attempt) {
  const job = await requireAttempt(ctx, args);
  if (job.task.kind !== "find_concepts") throw new Error("This job doesn't look for Concepts.");
  return { ...job, chapter: job.task.chapter, isAgain: job.task.again === true };
}
