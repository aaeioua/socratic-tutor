/**
 * Which Concept and Part one is now that Concepts were merged or split. What refers to a merged one, such as
 * a Thread, a link or a result, goes on doing so, and is read by this. So undoing a merge brings
 * everything back as it was. The answers before a split stay with the whole in the same way. What both do to
 * the answers is in edits.ts and mastery.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { partAfter } from "./edits";
import type { PartId } from "./policy";

const MAX_MERGED = 2000;
const MAX_SPLIT = 2000;
const MAX_UNMATCHED = 2000;

type Concept = Id<"concepts">;
type Teaching = NonNullable<Doc<"threads">["before"]>;
type Review = NonNullable<Doc<"threads">["review"]>;

/** Tells what the Concepts and Parts of a Project are now, and what they were. */
export async function mergesIn(ctx: QueryCtx, project: Id<"projects">) {
  const merged = await ctx.db
    .query("concepts")
    .withIndex("by_shown", (q) => q.eq("project", project).gt("merged.into", undefined))
    .take(MAX_MERGED);
  const halves = await ctx.db
    .query("concepts")
    .withIndex("by_split", (q) => q.eq("project", project).gt("split.from", undefined))
    .take(MAX_SPLIT);
  const unmatched = await unmatchedIn(ctx, project);
  const merges = merged.map(({ _id, merged }) => ({ _id, ...sure(merged) }));
  const splits = halves.map(({ _id, split }) => ({ _id, ...sure(split) }));
  const into = new Map(merges.map((one) => [one._id, one.into]));
  const same = new Map(merges.flatMap(({ pairs }) => pairs.map((pair) => [pair.part, pair.same])));
  const conceptNow = (id: Concept) => last(into, id);
  /** Those that were merged into this one itself, and when. */
  const mergedInto = (id: Concept) => merges.filter(({ into }) => into === id);

  /** The Concept that a Part is in now, from one that has it or had it. It goes through what was done since, in order. */
  const holderNow = (id: Concept, part: PartId) => {
    let [now, name, since] = [id, part, 0];
    for (;;) {
      const merge = merges.find(({ _id, at }) => _id === now && at > since);
      const split = splits
        .filter(({ from, parts, at }) => from === now && parts.includes(name) && at > since)
        .toSorted((a, b) => a.at - b.at)[0];
      if (split && !(merge && merge.at < split.at)) [now, since] = [split._id, split.at];
      else if (merge) [now, name, since] = [merge.into, partAfter(merge.pairs, name), merge.at];
      else return now;
    }
  };

  /** A Concept with those merged into it, also by way of others, by a time. */
  const membersOf = (id: Concept, until = Infinity) => {
    const members = new Set([id]);
    // A set goes on to what is added to it on the way.
    for (const one of members) for (const { _id, into, at } of merges) if (into === one && at < until) members.add(_id);
    return [...members];
  };

  /** The same with those that these were split off, as they were then. What was asked on its Parts, and taught of them, is with one of these. */
  const familyOf = (id: Concept, until = Infinity): Concept[] => {
    const members = membersOf(id, until);
    const origins = splits.filter(({ _id, at }) => members.includes(_id) && at < until);
    return [...new Set([...members, ...origins.flatMap(({ from, at }) => familyOf(from, at))])];
  };

  return {
    isAnyMerged: merges.length > 0,
    unmatched,
    conceptNow,
    partNow: (id: PartId) => last(same, id),
    holderNow,
    membersOf,
    familyOf,
    mergedInto,
    /** Whether a question was on a Concept as it is now. Which Part it was on isn't known of one from before the app kept that. */
    isOn: (id: Concept, { concept, part }: { concept: Concept; part?: PartId }) =>
      (part === undefined ? conceptNow(concept) : holderNow(concept, part)) === id,
    /** When its pages last changed because one was merged into it or a Chapter's match was undone, by a time. */
    pagesChangedAt: (id: Concept, until = Infinity) => {
      const apart = unmatched.filter(({ from }) => from === id);
      return Math.max(0, ...[...mergedInto(id), ...apart].map(({ at }) => at).filter((at) => at < until));
    },
    /** What this one was split off, and when. */
    originOf: (id: Concept) => splits.find(({ _id }) => _id === id),
    /** Those that an answer on this one can count for: it is part of them, or they were split off it. */
    affectedBy: (id: Concept) => {
      const all = new Set([id]);
      for (const one of all) {
        const merge = into.get(one);
        if (merge) all.add(merge);
        for (const { _id, from } of splits) if (from === one) all.add(_id);
      }
      return [...all].filter((one) => !into.has(one));
    },
  };
}
type Merges = Awaited<ReturnType<typeof mergesIn>>;

/** The Concepts that the Learner said aren't the same as another, with that one and the Chapter that had been matched to it. */
async function unmatchedIn(ctx: QueryCtx, project: Id<"projects">) {
  const concepts = await ctx.db
    .query("concepts")
    .withIndex("by_unmatched", (q) => q.eq("project", project).gt("unmatched.from", undefined))
    .take(MAX_UNMATCHED);
  return concepts.map(({ _id, unmatched }) => ({ _id, ...sure(unmatched) }));
}

/**
 * Tells what a Chapter means by a Concept that it isn't to be matched to, because the Learner said that its
 * version isn't the same: that version. A half that was split off since isn't the same either. Once the Learner
 * has merged the two, they are.
 */
export async function keptApartFrom(ctx: QueryCtx, project: Id<"projects">, chapter: Id<"chapters">) {
  const { conceptNow, originOf, unmatched } = await mergesIn(ctx, project);
  const apart = unmatched.filter((one) => one.chapter === chapter && !one.undone);
  const isPartOf = (id: Concept, from: Concept, since: number): boolean => {
    if (conceptNow(id) === conceptNow(from)) return true;
    const origin = originOf(conceptNow(id));
    return origin !== undefined && origin.at > since && isPartOf(origin.from, from, since);
  };
  return (id: Concept) =>
    apart.find(({ _id, from, at }) => conceptNow(_id) !== conceptNow(id) && isPartOf(id, from, at))?._id;
}

/**
 * The Chapters that were matched to a Concept: those that teach it besides the one it was found in first. One
 * that came with a merge is no match, because that was the Learner's doing.
 */
export async function matchesOf(ctx: QueryCtx, { _id, project, quotes }: Doc<"concepts">) {
  const { familyOf } = await mergesIn(ctx, project);
  const ids = familyOf(_id);
  const family = await Promise.all(ids.map(async (id) => sure(await ctx.db.get(id))));
  // A half was found where the whole was. One whose "Not the same" was undone is a match again.
  const found = family.filter(({ split, unmatched }) => !(split && ids.includes(split.from)) && !unmatched?.undone);
  // One that was drafted for a goal was on the map before any Chapter.
  const own = new Set(found.filter(({ drafted }) => !drafted).map(({ quotes }) => quotes[0]?.chapter));
  const chapters = [...new Set(quotes.map(({ chapter }) => chapter))];
  // Once the Source that it was found in is removed, the only one left is no match.
  return chapters.length > 1 || found.some(({ drafted }) => drafted) ? chapters.filter((id) => !own.has(id)) : [];
}

/** Whether an undo put a Concept back into this one, which has had all its quotes since, so it brings nothing of its own. */
export function isPutBack({ split, unmatched }: Pick<Doc<"concepts">, "split" | "unmatched">, into: Concept) {
  return split?.from === into || unmatched?.undone === true;
}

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
  if (!merges.isAnyMerged) return thread;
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
