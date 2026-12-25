/**
 * What comes after a Concept: the next one, or once all are mastered, the next
 * Chapter. And what the Learner may have to go back to.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { booksOf, taughtConcepts } from "./bookList";
import { chaptersOf } from "./chapters";
import { linksOf } from "./concepts";
import { conceptsJob } from "./jobs";

type Concept = Pick<Doc<"concepts">, "_id" | "status">;
type Link = Pick<Doc<"links">, "concept" | "prerequisite">;

/**
 * The first of these that isn't mastered and whose Prerequisites are, or if there
 * is none, the first that isn't mastered. `all` are those on the map. What a
 * Concept needs from a Chapter not yet started doesn't count.
 */
export function firstToLearn<One extends Concept>(some: One[], all: Concept[], links: Link[]): One | undefined {
  const left = new Set(all.filter(({ status }) => status !== "mastered").map(({ _id }) => _id));
  const open = some.filter(({ _id }) => left.has(_id));
  return open.find(({ _id }) => neededBy(_id, links).every((needed) => !left.has(needed))) ?? open[0];
}

function neededBy(concept: Id<"concepts">, links: Link[]) {
  return links.flatMap((link) =>
    link.concept === concept && "concept" in link.prerequisite ? [link.prerequisite.concept] : [],
  );
}

export type Ahead = {
  next?: Doc<"concepts">;
  // Only if there is no next Concept.
  chapter?: { title: string; isStarted: boolean };
  // The Prerequisites of this Concept that aren't mastered.
  missing: Doc<"concepts">[];
};

/** What lies ahead once this Concept is mastered. */
export async function aheadOf(ctx: QueryCtx, concept: Doc<"concepts">): Promise<Ahead> {
  const { project } = concept;
  const links = await linksOf(ctx, project);
  const others = (await taughtConcepts(ctx, project)).filter(({ _id }) => _id !== concept._id);
  const next = firstToLearn(others, others, links);
  const needed = neededBy(concept._id, links);
  return {
    next,
    chapter: next ? undefined : await nextChapter(ctx, project, concept.quotes[0]?.chapter),
    missing: others.filter(({ _id, status }) => needed.includes(_id) && status !== "mastered"),
  };
}

/** The Concepts that the Learner has mastered. */
export async function masteredIn(ctx: QueryCtx, project: Id<"projects">) {
  return (await taughtConcepts(ctx, project)).filter(({ status }) => status === "mastered");
}

/**
 * The same for a Thread that has no Concept yet. One that was started from a
 * Chapter begins with a Concept of that Chapter, once those are found.
 */
export async function aheadIn(ctx: QueryCtx, { project, chapter: id }: Doc<"threads">): Promise<Ahead> {
  const all = await taughtConcepts(ctx, project);
  const chapter = id && (await ctx.db.get(id));
  if (chapter && !chapter.conceptsFound) return { missing: [] };
  const links = await linksOf(ctx, project);
  const own = all.filter(({ quotes }) => quotes.some((quote) => quote.chapter === id));
  const next = firstToLearn(own, all, links) ?? firstToLearn(all, all, links);
  const isDone = !next && all.length > 0;
  return { next, chapter: isDone ? await nextChapter(ctx, project, id) : undefined, missing: [] };
}

/** The first Chapter after this one whose Concepts aren't on the map, else the first of all. */
async function nextChapter(ctx: QueryCtx, project: Id<"projects">, after?: Id<"chapters">) {
  const books = await booksOf(ctx, project);
  const lists = await Promise.all(books.map(({ source }) => chaptersOf(ctx, source._id)));
  const chapters = lists.flat().filter(({ kind }) => kind === "chapter");
  const from = chapters.findIndex(({ _id }) => _id === after) + 1;
  const next = [...chapters.slice(from), ...chapters.slice(0, from)].find(({ conceptsFound }) => !conceptsFound);
  return next && { title: next.title, isStarted: (await conceptsJob(ctx, next._id)) !== null };
}
