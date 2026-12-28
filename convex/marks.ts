// The marks beside a Source's text, which show the Learner where a Concept is introduced and how they stand with it.
import { v } from "convex/values";
import { query } from "./_generated/server";
import { conceptsOf } from "./concepts";
import { pieceAt } from "./highlight";
import { hasPages } from "./kinds";
import { requireOwner, requireSource } from "./owner";
import { bestText } from "./pageReading";
import { pageOf, piecesOn } from "./pages";
import { placesOfQuote, wordsShown } from "./quotePlaces";
import schema from "./schema";

const { name, status, reviewDates } = schema.tables.concepts.validator.fields;
const { y, height } = schema.tables.positions.validator.fields.items.element.fields;

/**
 * The Concepts that a Source introduces from one of its pages to another, or pieces if it is a text, one for each
 * place. A quote that isn't found has none.
 */
export const list = query({
  args: { source: v.id("sources"), first: v.number(), last: v.number() },
  returns: v.array(
    v.object({
      concept: v.id("concepts"),
      name,
      status,
      reviewDates,
      page: v.number(),
      // What to look for in the page's best text.
      shown: v.optional(v.object({ words: v.string(), isAtEnd: v.boolean() })),
      // Where the line is on the page of a PDF, in points from its top.
      line: v.optional(v.object({ y, height })),
    }),
  ),
  handler: async (ctx, { source, first, last }) => {
    const owner = await requireOwner(ctx);
    const { project, kind } = await requireSource(ctx, owner, source);
    const introduced = (await conceptsOf(ctx, project)).flatMap(({ _id, name, status, reviewDates, quotes }) => {
      const here = quotes.flatMap(({ source: from, page, words }) =>
        from === source && page !== undefined && first <= page && page <= last ? [{ page, words }] : [],
      );
      // Two that were merged can have the same quote.
      const places = new Map(here.map((one) => [`${one.page} ${one.words}`, one]));
      return [...places.values()].map((place) => ({ concept: _id, name, status, reviewDates, ...place }));
    });
    const byPage = [...Map.groupBy(introduced, ({ page }) => page)];
    const marks = await Promise.all(
      byPage.map(async ([n, some]) => {
        const [page, next] = [await pageOf(ctx, source, n), await pageOf(ctx, source, n + 1)];
        if (!page) return [];
        const pieces = hasPages(kind) ? await piecesOn(ctx, source, n) : [];
        return some.flatMap(({ words, ...concept }) => {
          const places = placesOfQuote(words, page, next);
          const shown = wordsShown(places, bestText(page).text);
          const piece = pieces.length > 0 ? pieceAt(places, page, pieces) : undefined;
          if (!shown && !piece) return [];
          return [{ ...concept, shown, line: piece && { y: piece.y, height: piece.height } }];
        });
      }),
    );
    return marks.flat();
  },
});
