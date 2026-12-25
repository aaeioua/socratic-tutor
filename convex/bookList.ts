/** What the tutor is told of a Project's books beyond the pages it is given: their contents, and the Concepts on the map. */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { inBookOrder } from "./concepts";
import { contentsText } from "./tutorPrompt";
import type { ListedBook } from "./tutorPrompt";

const MAX_SOURCES = 100;
// Of all the lists together, in characters. Longer ones would crowd out the Thread.
// Hungerford's 23 Chapters with their sections take about 5,000.
const MAX_LENGTH = 20_000;

/** A Project's Sources in the order they were added. If there are several, each has a tag to be told apart by. */
export async function booksOf(ctx: QueryCtx, project: Id<"projects">) {
  const sources = await ctx.db
    .query("sources")
    .withIndex("by_project", (q) => q.eq("project", project))
    .take(MAX_SOURCES);
  return sources.map((source, i) => ({ source, tag: sources.length > 1 ? `S${i + 1}` : undefined }));
}

/** Tells which tag a Source goes by, if it has one. */
export async function tagsOf(ctx: QueryCtx, project: Id<"projects">) {
  const books = await booksOf(ctx, project);
  return (source: Id<"sources">) => books.find((book) => book.source._id === source)?.tag;
}

/** The Concepts that can be taught: those of the started Chapters. */
export async function taughtConcepts(ctx: QueryCtx, project: Id<"projects">) {
  return (await inBookOrder(ctx, project)).filter(isTaught);
}

/** Without Parts there is nothing to ask about yet. */
export function isTaught({ parts }: Doc<"concepts">) {
  return parts.length > 0;
}

/** The lists for the Thread's next message, unless the model has them as they are now. */
export async function newContents(ctx: QueryCtx, thread: Doc<"threads">): Promise<string | undefined> {
  const contents = await contentsOf(ctx, thread.project);
  const sentLast = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread._id))
    .order("desc")
    // One that waits isn't part of what the model gets.
    .filter((q) => q.and(q.eq(q.field("hasContents"), true), q.neq(q.field("status"), "waiting")))
    .first();
  return sentLast?.sent.includes(contents) ? undefined : contents;
}

async function contentsOf(ctx: QueryCtx, project: Id<"projects">) {
  const ready = (await booksOf(ctx, project)).filter(({ source }) => source.status === "ready");
  const books: ListedBook[] = await Promise.all(
    ready.map(async ({ source, tag }) => ({
      name: source.name,
      tag,
      chapters: (await chaptersOf(ctx, source._id)).filter(({ kind }) => kind === "chapter"),
    })),
  );
  const concepts = (await taughtConcepts(ctx, project)).map(({ name }) => name);
  const whole = contentsText(books, concepts);
  if (whole.length <= MAX_LENGTH) return whole;
  const short = books.map((book) => ({
    ...book,
    chapters: book.chapters.map(({ title, first }) => ({ title, first })),
  }));
  return contentsText(short, concepts);
}
