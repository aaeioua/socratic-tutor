/**
 * What comes after a Concept: the next one, or once all are mastered, the next
 * Chapter. And what the Learner may have to go back to.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { booksOf, taughtConcepts } from "./bookList";
import { chaptersOf } from "./chapters";
import { linksOf } from "./concepts";
import { conceptsJob, isStarted } from "./jobs";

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

/**
 * Of these Chapters and Concepts, those that the tutor goes on to by itself: of Chapters that the Learner started. A
 * Concept that no Source teaches any more is among them, and one that was drafted for their goal.
 */
async function startedOf(ctx: QueryCtx, concepts: Doc<"concepts">[]) {
  const ids = [...new Set(concepts.flatMap(({ quotes }) => quotes.map(({ chapter }) => chapter)))];
  const areStarted = await Promise.all(ids.map(async (id) => isStarted(await conceptsJob(ctx, id))));
  const chapters = new Set(ids.filter((_, i) => areStarted[i]));
  const isOpen = ({ quotes, drafted }: Doc<"concepts">) => drafted || quotes.length === 0 || quotes.some(({ chapter }) => chapters.has(chapter));
  return { chapters, concepts: concepts.filter(isOpen) };
}

/** A Thread finishes its own Chapter first, and then goes by the book's order. */
function nextIn(chapter: Id<"chapters"> | undefined, started: Doc<"concepts">[], links: Link[]) {
  const own = started.filter(({ quotes }) => quotes.some((quote) => quote.chapter === chapter));
  return firstToLearn(own, started, links) ?? firstToLearn(started, started, links);
}

/**
 * What lies ahead of a Thread once this Concept is mastered. If the Thread wasn't started from a Chapter, its own is
 * that of the Concept.
 */
export async function aheadOf(ctx: QueryCtx, { chapter }: Doc<"threads">, concept: Doc<"concepts">): Promise<Ahead> {
  const { project } = concept;
  const links = await linksOf(ctx, project);
  const all = await taughtConcepts(ctx, project);
  const started = await startedOf(ctx, all);
  const others = started.concepts.filter(({ _id }) => _id !== concept._id);
  const taughtIn = concept.quotes.map((quote) => quote.chapter);
  const taughtFirstIn = taughtIn.find((id) => started.chapters.has(id));
  const next = nextIn(chapter ?? taughtFirstIn, others, links);
  // The Thread may have left its own Chapter.
  const now = taughtIn.find((id) => id === chapter) ?? taughtFirstIn ?? taughtIn[0];
  const needed = neededBy(concept._id, links);
  return {
    next,
    chapter: next ? undefined : await nextChapter(ctx, project, now),
    // Offered only, so one of a Chapter that isn't started may be among them.
    missing: all.filter(({ _id, status }) => needed.includes(_id) && status !== "mastered"),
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
  const { concepts: started } = await startedOf(ctx, await taughtConcepts(ctx, project));
  const chapter = id && (await ctx.db.get(id));
  if (chapter && !chapter.conceptsFound) return { missing: [] };
  const links = await linksOf(ctx, project);
  const next = nextIn(id, started, links);
  const isDone = !next && started.length > 0;
  return { next, chapter: isDone ? await nextChapter(ctx, project, id) : undefined, missing: [] };
}

/**
 * The first Chapter after this one that isn't started, or whose Concepts aren't all found, else the first of all. If
 * this one isn't started, it is the next.
 */
async function nextChapter(ctx: QueryCtx, project: Id<"projects">, after?: Id<"chapters">) {
  const books = await booksOf(ctx, project);
  const lists = await Promise.all(books.map(({ source }) => chaptersOf(ctx, source._id)));
  const chapters = lists.flat().filter(({ kind }) => kind === "chapter");
  const from = chapters.findIndex(({ _id }) => _id === after) + 1;
  const areStarted = await Promise.all(chapters.map(async ({ _id }) => isStarted(await conceptsJob(ctx, _id))));
  const inOrder = chapters.map(({ _id, title, conceptsFound }, i) => ({ _id, title, conceptsFound, isStarted: areStarted[i] === true }));
  const next =
    inOrder.find((one) => one._id === after && !one.isStarted) ??
    [...inOrder.slice(from), ...inOrder.slice(0, from)].find((one) => !one.isStarted || !one.conceptsFound);
  return next && { title: next.title, isStarted: next.isStarted };
}
