/**
 * Which Concept and Part one is now that Concepts were merged. What refers to the merged one, such as
 * a Thread, a link or a result, goes on doing so, and is read by this. So undoing a merge brings
 * everything back as it was. What a merge does to the answers is in edits.ts and mastery.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import type { PartId } from "./policy";

const MAX_MERGED = 2000;

type Concept = Id<"concepts">;
type Teaching = NonNullable<Doc<"threads">["before"]>;
type Review = NonNullable<Doc<"threads">["review"]>;

/** Tells what the Concepts and Parts of a Project are now. */
export async function mergesIn(ctx: QueryCtx, project: Id<"projects">) {
  const merged = await ctx.db
    .query("concepts")
    .withIndex("by_shown", (q) => q.eq("project", project).gt("merged.into", undefined))
    .take(MAX_MERGED);
  const merges = merged.map(({ _id, merged }) => ({ _id, ...sure(merged) }));
  const into = new Map(merges.map((one) => [one._id, one.into]));
  const same = new Map(merges.flatMap(({ pairs }) => pairs.map((pair) => [pair.part, pair.same])));
  return {
    isAny: merges.length > 0,
    conceptNow: (id: Concept) => last(into, id),
    partNow: (id: PartId) => last(same, id),
    /** A Concept with those merged into it, also by way of others. */
    membersOf: (id: Concept) => {
      const members = new Set([id]);
      // A set goes on to what is added to it on the way.
      for (const one of members) for (const { _id, into } of merges) if (into === one) members.add(_id);
      return [...members];
    },
    /** When one was last merged into this one. */
    mergedAt: (id: Concept) => Math.max(0, ...merges.filter(({ into }) => into === id).map(({ at }) => at)),
  };
}
type Merges = Awaited<ReturnType<typeof mergesIn>>;

function last<One>(next: Map<One, One>, first: One) {
  let now = first;
  for (let then = next.get(now); then !== undefined; then = next.get(now)) now = then;
  return now;
}

/** The Concept that a merged one is part of now, or the same one. */
export async function conceptNow(ctx: QueryCtx, concept: Doc<"concepts">): Promise<Doc<"concepts">> {
  let now = concept;
  while (now.merged) now = sure(await ctx.db.get(now.merged.into));
  return now;
}

/** A merged Concept with each that it went into, one by way of the other. Of one that isn't merged, only itself. */
export async function withHolders(ctx: QueryCtx, id: Concept) {
  const all = [sure(await ctx.db.get(id))];
  for (const { merged } of all) if (merged) all.push(sure(await ctx.db.get(merged.into)));
  return all;
}

/** A Thread with its Concepts and Parts as they are now. An open question keeps its Part, and a Review its place. */
export async function threadNow(ctx: QueryCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  const merges = await mergesIn(ctx, thread.project);
  if (!merges.isAny) return thread;
  return {
    ...thread,
    ...teachingNow(thread, merges),
    before: thread.before && { ...thread.before, ...teachingNow(thread.before, merges) },
    review: thread.review && reviewNow(thread.review, thread.concept, merges),
  };
}

function teachingNow({ concept, chosen, openQuestion, taught, explained }: Teaching, { conceptNow, partNow }: Merges) {
  return {
    concept: concept && conceptNow(concept),
    chosen: chosen && conceptNow(chosen),
    openQuestion: openQuestion && { ...openQuestion, part: partNow(openQuestion.part) },
    taught: taught === undefined ? undefined : partNow(taught),
    explained: explained && [...new Set(explained.map(partNow))],
  };
}

/**
 * A Review asks one question on each Concept, so of two that are one now, the later goes, unless it has been
 * asked. It is kept aside, for when the merge is undone.
 */
function reviewNow(review: Review, at: Concept | undefined, { conceptNow, partNow }: Merges): Review {
  const place = review.items.findLastIndex(({ concept }) => concept === at);
  const now = review.items.map(({ concept, part }) => ({ concept: conceptNow(concept), part: partNow(part) }));
  const isLeftOut = now.map(({ concept, part }, i) => {
    const isRepeat = (other: Review["items"][number], j: number) => j < i && other.concept === concept && (j >= place || other.part === part);
    return i > place && now.some(isRepeat);
  });
  const repeats = [...(review.repeats ?? []), ...review.items.filter((_, i) => isLeftOut[i])];
  return { ...review, items: now.filter((_, i) => !isLeftOut[i]), repeats: repeats.length > 0 ? repeats : undefined };
}
