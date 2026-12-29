/**
 * What the tutor looks up before it replies: the passages that a search finds in
 * the Learner's books, whole pages, or another Concept. When it may, and how it
 * asks, is in replyFormat.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { isBookless, readyBooks, tagsOf } from "./bookList";
import { sure } from "./checks";
import { headingAt } from "./citations";
import type { PagePicture } from "./figures";
import { pageNumbered, pageOf } from "./pages";
import type { Lookup } from "./replyFormat";
import { hasPages } from "./kinds";
import { placeNamer } from "./placeNames";
import { sourcesUsed } from "./taughtFrom";
import { asGiven, asTaught, moveTo } from "./turn";
import { NOTHING_TO_SEARCH, pagesText, passagesText } from "./tutorPrompt";

const MAX_SEARCHES = 3;
// Convex ignores the words after these.
const MAX_WORDS = 16;
// Of each search, how many passages are ranked against those of the others, and how
// many of all of them the tutor gets. Tried in prototype/search.
const RANKED = 10;
// Convex refuses to go through more than 1024 of what a search finds.
const MAX_FOUND = 1000;
const MAX_PASSAGES = 5;
// Keeps a first place in one search from outdoing good places in several.
const RANK_OFFSET = 60;
const MAX_PAGES = 2;
// As in "59", "p. 59", "page 59" or "S2 p. 59".
const PAGE_NUMBER = /^(?:(S\d+)\W+)?(?:(?:pp?|pages?)(?:\.\s*|\s+))?(.+)$/i;

type Found = {
  answer: string;
  given: { source: Id<"sources">; page: number }[];
  // The pages of a Concept that go along as pictures.
  pictures?: PagePicture[];
  // The Concept that the Thread moves to.
  pagesOf?: Id<"concepts">;
};

/** What to send the tutor in return, and the pages it has then been given. */
export async function lookUp(
  ctx: QueryCtx,
  thread: Doc<"threads">,
  message: Doc<"messages">,
  reply: Doc<"messages">,
  lookup: Lookup,
): Promise<Found> {
  if (lookup.by === "concept") return await moveTo(ctx, thread, message, reply, lookup.name);
  if (await isBookless(ctx, thread.project)) return { answer: NOTHING_TO_SEARCH, given: [] };
  if (lookup.by === "pages") return await pagesNumbered(ctx, thread, lookup.numbers);
  const { words } = lookup;
  const passages = await search(ctx, thread.project, words.length > 0 ? words : [message.shown]);
  const tagOf = await tagsOf(ctx, thread.project);
  const nameOf = placeNamer(ctx);
  const shown = await Promise.all(
    passages.map(async ({ source, page: n, text }) => {
      const page = sure(await pageOf(ctx, source, n));
      const place = await nameOf(page);
      return { tag: tagOf(source), printed: page.printed, heading: place && headingAt(page.text, place, text), text };
    }),
  );
  return { answer: passagesText(shown), given: passages.map(({ source, page }) => ({ source, page })) };
}

async function pagesNumbered(ctx: QueryCtx, thread: Doc<"threads">, numbers: string[]): Promise<Found> {
  const books = await readyBooks(ctx, thread.project);
  const concept = thread.concept && (await ctx.db.get(thread.concept));
  const taught = concept ? await sourcesUsed(ctx, concept) : [];
  const found = await Promise.all(
    numbers.slice(0, MAX_PAGES).map(async (written) => {
      const [, tag, number] = sure(PAGE_NUMBER.exec(written));
      const tagged = books.filter((book) => tag && book.tag === tag.toUpperCase());
      // Without a tag, it is most likely in the book that is being taught.
      // The Learner knows no numbers of a text, so the ones they name are a PDF's.
      const inOrder = [...books.filter(({ source }) => taught.includes(source._id)), ...books].toSorted(
        (a, b) => Number(hasPages(b.source.kind)) - Number(hasPages(a.source.kind)),
      );
      // That of a removed one is on no book, and another mustn't be taken for it.
      const isTagged = tag && books.some((book) => book.tag);
      for (const { source } of isTagged ? tagged : inOrder) {
        const page = await pageNumbered(ctx, source._id, sure(number));
        if (page) return { page };
      }
      return { missing: `There is no page ${written}.` };
    }),
  );
  const pages = found.flatMap(({ page }) => (page ? [page] : []));
  const missing = found.flatMap(({ missing }) => missing ?? []);
  const texts = pagesText(await asTaught(ctx, thread.project, pages));
  return { answer: [...missing, texts].join("\n"), given: pages.map(asGiven) };
}

/** The passages of all of a Project's Sources that fit these searches best, taken together. */
async function search(ctx: QueryCtx, project: Id<"projects">, searches: string[]) {
  const books = new Set((await readyBooks(ctx, project)).map(({ source }) => source._id));
  const ranked = await Promise.all(
    searches.slice(0, MAX_SEARCHES).map(async (words) => {
      const found = ctx.db
        .query("passages")
        .withSearchIndex("search", (q) =>
          q.search("text", words.trim().split(/\s+/).slice(0, MAX_WORDS).join(" ")).eq("project", project),
        );
      const passages = [];
      let seen = 0;
      for await (const passage of found) {
        // Those of a removed Source are there until they are cleared, and may come before all others.
        if (books.has(passage.source)) passages.push(passage);
        seen++;
        if (passages.length === RANKED || seen === MAX_FOUND) break;
      }
      return passages;
    }),
  );
  const found = new Map<Id<"passages">, { passage: Doc<"passages">; score: number }>();
  for (const [rank, passage] of ranked.flatMap((passages) => [...passages.entries()])) {
    const score = (found.get(passage._id)?.score ?? 0) + 1 / (RANK_OFFSET + rank);
    found.set(passage._id, { passage, score });
  }
  return [...found.values()]
    .toSorted((a, b) => b.score - a.score)
    .slice(0, MAX_PASSAGES)
    .map(({ passage }) => passage);
}
