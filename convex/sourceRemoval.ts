/**
 * Removes a Source from its Project. Everything that the Learner sees changes in one step, so they never see
 * half of it. Its pages and jobs, which nothing leads to by then, go after that in deletion.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { booksOf } from "./bookList";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import { settle } from "./conceptEdits";
import { allConceptsOf, savedLinksOf } from "./concepts";
import { clearSource } from "./deletion";
import { findConceptsAnew } from "./jobs";
import { sourcesUsed, stillTaughtFrom, withQuotes } from "./taughtFrom";
import { NOT_KEPT } from "./turn";

type Concept = Doc<"concepts">;

export async function removeSource(ctx: MutationCtx, source: Doc<"sources">) {
  const { _id, project, file } = source;
  const { going, staying } = await conceptsWithout(ctx, source);
  const taughtFromIt = new Set<Id<"concepts">>();
  for (const one of staying) if ((await sourcesUsed(ctx, one)).includes(_id)) taughtFromIt.add(one._id);
  await keepNumber(ctx, source);

  const chapters = new Set((await chaptersOf(ctx, _id)).map((one) => one._id));
  for (const chapter of chapters) await ctx.db.delete(chapter);
  await ctx.storage.delete(file);
  await ctx.db.delete(_id);

  for (const one of staying) await takePages(ctx, one, _id, taughtFromIt.has(one._id));
  const gone = new Set(going.map((one) => one._id));
  for (const concept of gone) await ctx.db.delete(concept);
  await clearLinks(ctx, project, gone, chapters);
  await clearThreads(ctx, project, gone, chapters);

  await clearSource(ctx, _id);
  if (gone.size > 0) await findConceptsAnew(ctx, project);
}

/**
 * The Concepts that a Source teaches: those that go with it, and those that stay. One stays if another Source
 * teaches it too, if it was drafted for the Learner's goal, or if they have touched it. Also the deleted and merged ones are among them.
 */
export async function conceptsWithout(ctx: QueryCtx, { _id, project }: Pick<Doc<"sources">, "_id" | "project">) {
  const taught = (await allConceptsOf(ctx, project)).filter(({ quotes }) => quotes.some(({ source }) => source === _id));
  const isTouched = await touchedIn(ctx, project);
  const going: Concept[] = [];
  const staying: Concept[] = [];
  for (const one of taught) {
    const isElsewhere = one.quotes.some(({ source }) => source !== _id);
    (isElsewhere || one.drafted || (await isTouched(one)) ? staying : going).push(one);
  }
  return { going, staying };
}

/**
 * Tells whether the Learner has answered, corrected or edited a Concept: it has something in the log, or it is in
 * an edit of another one, which can't be read or undone without it. A link that was removed may have been to an idea
 * then, so the edit doesn't name the Concept that this turned out to be.
 */
export async function touchedIn(ctx: QueryCtx, project: Id<"projects">) {
  const inEdits = new Set<Id<"concepts">>();
  for (const type of ["edit", "undo"] as const) {
    const entries = ctx.db.query("log").withIndex("by_type", (q) => q.eq("project", project).eq("entry.type", type));
    for await (const { entry } of entries) {
      if (!("change" in entry)) continue;
      const { change } = entry;
      if ("other" in change) inEdits.add(change.other);
      if ("prerequisite" in change && "concept" in change.prerequisite) inEdits.add(change.prerequisite.concept);
    }
  }
  for (const { gone, prerequisite } of await savedLinksOf(ctx, project)) {
    if (gone === "removed" && "concept" in prerequisite) inEdits.add(prerequisite.concept);
  }
  return async ({ _id }: Pick<Concept, "_id">) => {
    if (inEdits.has(_id)) return true;
    return (await ctx.db.query("log").withIndex("by_concept", (q) => q.eq("concept", _id)).first()) !== null;
  };
}

/** Keeps the number that the tutor knows this Source by from going to another. It knows none that was never read. */
async function keepNumber(ctx: MutationCtx, { _id, project, status, scan }: Doc<"sources">) {
  // A scan may have been read before, in other languages.
  if (status !== "ready" && !scan) return;
  const book = (await booksOf(ctx, project)).find(({ source }) => source._id === _id);
  const { removedSourceNumbers = [] } = sure(await ctx.db.get(project));
  // One past the last that is listed never had any.
  if (book) await ctx.db.patch(project, { removedSourceNumbers: [...removedSourceNumbers, book.number] });
}

/** Takes a Source's pages from a Concept that stays. */
async function takePages(ctx: MutationCtx, concept: Concept, source: Id<"sources">, isUsed: boolean) {
  const quotes = concept.quotes.filter((one) => one.source !== source);
  const { chosenSources, ...left } = withQuotes(concept, quotes);
  const choice = chosenSources ?? concept.chosenSources;
  const sources = choice?.sources.filter((one) => one !== source) ?? [];
  await ctx.db.patch(concept._id, {
    ...left,
    taughtFrom: await stillTaughtFrom(ctx, concept.taughtFrom, quotes),
    chosenSources: choice && sources.length > 0 ? { ...choice, sources } : undefined,
    ...(isUsed && { pagesChangedAt: Date.now() }),
  });
}

/** Deletes the links of the Concepts that go, and those that waited for one of these Chapters. */
export async function clearLinks(ctx: MutationCtx, project: Id<"projects">, gone: Set<Id<"concepts">>, chapters: Set<Id<"chapters">>) {
  for (const { _id, concept, prerequisite } of await savedLinksOf(ctx, project)) {
    const isLost = "concept" in prerequisite ? gone.has(prerequisite.concept) : chapters.has(prerequisite.chapter);
    if (isLost || gone.has(concept)) await ctx.db.delete(_id);
  }
  await settle(ctx, project);
}

/** Has every Thread go on without the Concepts and Chapters that are gone. An open question on one is dropped. */
async function clearThreads(ctx: MutationCtx, project: Id<"projects">, gone: Set<Id<"concepts">>, chapters: Set<Id<"chapters">>) {
  type Teaching = Pick<Doc<"threads">, "concept" | "chosen">;
  const withoutGone = ({ concept, chosen }: Teaching) => ({
    ...(concept && gone.has(concept) && { ...NOT_KEPT, concept: undefined }),
    ...(chosen && gone.has(chosen) && { chosen: undefined }),
  });
  for await (const thread of ctx.db.query("threads").withIndex("by_project", (q) => q.eq("project", project))) {
    const { _id, chapter, before } = thread;
    const left = {
      ...withoutGone(thread),
      ...(chapter && chapters.has(chapter) && { chapter: undefined }),
      ...(before && Object.keys(withoutGone(before)).length > 0 && { before: { ...before, ...withoutGone(before) } }),
    };
    if (Object.keys(left).length > 0) await ctx.db.patch(_id, left);
  }
}
