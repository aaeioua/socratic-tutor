/** What the tutor is told of a Project's books beyond the pages it is given: their contents, and the Concepts on the map. */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { inBookOrder } from "./concepts";
import type { History } from "./history";
import { hasPages } from "./kinds";
import { contentsText } from "./tutorPrompt";
import type { ListedBook } from "./tutorPrompt";

const MAX_SOURCES = 100;
// Of all the lists together, in characters. Longer ones would crowd out the Thread.
// Hungerford's 23 Chapters with their sections take about 5,000.
const MAX_LENGTH = 20_000;

/**
 * A Project's Sources in the order they were added, with their numbers. If there are or were several, each has a
 * tag to be told apart by. The number of a removed one isn't used again, so a tag means the same all through a Thread.
 */
export async function booksOf(ctx: QueryCtx, project: Id<"projects">) {
  const sources = await ctx.db
    .query("sources")
    .withIndex("by_project", (q) => q.eq("project", project))
    .take(MAX_SOURCES);
  const removed = await removedFrom(ctx, project);
  const hasTags = sources.length + removed.length > 1;
  let number = 0;
  return sources.map((source) => {
    do number++;
    while (removed.includes(number));
    return { source, number, tag: hasTags ? `S${number}` : undefined };
  });
}

/** Those that have been read. Until then, a Source has only some of its text, and no printed page numbers. */
export async function readyBooks(ctx: QueryCtx, project: Id<"projects">) {
  return (await booksOf(ctx, project)).filter(({ source }) => source.status === "ready");
}

/**
 * Whether the tutor teaches from general knowledge alone, because there is no Source yet. One that is being read
 * counts from when it is ready, if the Learner began with a goal. Once one was removed, its Threads have pages of it.
 */
export async function isBookless(ctx: QueryCtx, project: Id<"projects">) {
  const books = await booksOf(ctx, project);
  if (books.some(({ source }) => source.status === "ready") || (await removedFrom(ctx, project)).length > 0) return false;
  return books.length === 0 || (await ctx.db.get(project))?.goal !== undefined;
}

/** The numbers of the Sources that were removed from a Project. */
async function removedFrom(ctx: QueryCtx, project: Id<"projects">) {
  return (await ctx.db.get(project))?.removedSourceNumbers ?? [];
}

/** Tells which tag a Source goes by, if it has one. */
export async function tagsOf(ctx: QueryCtx, project: Id<"projects">) {
  const books = await booksOf(ctx, project);
  return (source: Id<"sources">) => books.find((book) => book.source._id === source)?.tag;
}

/** The Concepts that can be taught, also those of Chapters that the Learner hasn't started. */
export async function taughtConcepts(ctx: QueryCtx, project: Id<"projects">) {
  return (await inBookOrder(ctx, project)).filter(isTaught);
}

/** Without Parts there is nothing to ask about yet. */
export function isTaught({ parts }: Doc<"concepts">) {
  return parts.length > 0;
}

/** The lists for the Thread's next message, unless the model has them as they are now. */
export async function newContents(
  ctx: QueryCtx,
  thread: Doc<"threads">,
  { restart, messages }: History,
): Promise<string | undefined> {
  const contents = await contentsOf(ctx, thread.project);
  const sentLast = messages.findLast(({ hasContents }) => hasContents)?.sent ?? restart?.text;
  return sentLast?.includes(contents) ? undefined : contents;
}

export async function contentsOf(ctx: QueryCtx, project: Id<"projects">) {
  const ready = await readyBooks(ctx, project);
  const books: ListedBook[] = await Promise.all(
    ready.map(async ({ source, tag }) => ({
      name: source.name,
      tag,
      isText: !hasPages(source.kind),
      chapters: (await chaptersOf(ctx, source._id)).filter(({ kind }) => kind === "chapter"),
    })),
  );
  const concepts = (await taughtConcepts(ctx, project)).map(({ name }) => name);
  const removed = (await removedFrom(ctx, project)).toSorted((a, b) => a - b);
  const rest = { concepts, removed, isBookless: await isBookless(ctx, project), goal: (await ctx.db.get(project))?.goal };
  const whole = contentsText(books, rest);
  if (whole.length <= MAX_LENGTH) return whole;
  const short = books.map((book) => ({
    ...book,
    chapters: book.chapters.map(({ title, first }) => ({ title, first })),
  }));
  return contentsText(short, rest);
}
