/** How far a Review has got, and what it asks about next. */
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { toReview } from "./reviewDates";

type Review = NonNullable<Doc<"threads">["review"]>;
export type Item = Review["items"][number];

/** Those that nothing has come of since the Review began, in another Thread or by the Learner's own word, and whose Concept isn't deleted. */
async function stillToReview(ctx: QueryCtx, { day }: Review, items: Item[]) {
  const isLeft = await Promise.all(
    items.map(async ({ concept, part }) => {
      const { reviewDates, deleted } = sure(await ctx.db.get(concept));
      return !deleted && toReview(reviewDates, day).some((date) => date.part === part);
    }),
  );
  return items.filter((_, i) => isLeft[i]);
}

/** What a Review still has to ask about, from the Concept that it has got to. */
export function leftInReview(ctx: QueryCtx, thread: Doc<"threads">) {
  const review = sure(thread.review);
  return stillToReview(ctx, review, review.items.slice(placeIn(thread)));
}

/** The place in a Review of the Concept that it has got to. One that went on may have asked about another Part of it before. */
function placeIn({ review, concept }: Doc<"threads">) {
  return sure(review).items.findLastIndex((item) => item.concept === concept);
}

/** The Concept that a Review asks about after the one it has got to. */
export async function nextInReview(ctx: QueryCtx, thread: Doc<"threads">) {
  if (!thread.review || thread.reviewDone) return undefined;
  const [next] = await stillToReview(ctx, thread.review, thread.review.items.slice(placeIn(thread) + 1));
  return next ? sure(await ctx.db.get(next.concept)) : undefined;
}

/** Which Part of a Concept a Review asks about, by its place in it. */
export function reviewedPart({ review }: Doc<"threads">, { _id, parts }: Doc<"concepts">) {
  const item = review?.items.findLast(({ concept }) => concept === _id);
  return item && parts.findIndex(({ id }) => id === item.part);
}

/** How far a Review has got, for the page. */
export function progressOf(thread: Doc<"threads">) {
  if (!thread.review) return undefined;
  const of = thread.review.items.length;
  // Once it is done, a split can have taken its last question to another Concept.
  return { n: placeIn(thread) + 1 || of, of, isDone: thread.reviewDone === true };
}
