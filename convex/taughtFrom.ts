/**
 * Which Source a Concept is taught from when several teach it. Until the Learner chooses one, that is the
 * Source whose Chapter was started last. What was merged into it since brings its own. Once all that taught it
 * are removed, there is none.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { allConceptsOf } from "./concepts";
import { conceptsJob, startedAt } from "./jobs";
import { mergesIn } from "./merges";
import { requireConcept, requireOwner } from "./owner";
import schema from "./schema";

const { name } = schema.tables.sources.validator.fields;

/** The Sources that have pages on a Concept, or none if it is only one. */
export const get = query({
  args: { concept: v.id("concepts") },
  returns: v.array(
    v.object({
      _id: v.id("sources"),
      name,
      // It is taught from this one now, and from others too if they came with a merge.
      isUsed: v.boolean(),
      // Because the Learner chose it.
      isChosen: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const concept = await requireConcept(ctx, await requireOwner(ctx), args.concept);
    const ids = [...new Set(concept.quotes.map(({ source }) => source))];
    if (ids.length < 2) return [];
    const used = await sourcesUsed(ctx, concept);
    const chosen = choiceOn(concept)?.source;
    const sources = await Promise.all(ids.map(async (id) => sure(await ctx.db.get(id))));
    return sources
      .toSorted((a, b) => a._creationTime - b._creationTime)
      .map(({ _id, name }) => ({ _id, name, isUsed: used.includes(_id), isChosen: _id === chosen }));
  },
});

/** Has a Concept taught from this Source alone, from the Learner's next message on in every Thread. */
export const choose = mutation({
  args: { concept: v.id("concepts"), source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, { source, ...args }) => {
    const concept = await requireConcept(ctx, await requireOwner(ctx), args.concept);
    if (!concept.quotes.some((quote) => quote.source === source)) {
      throw new ConvexError({ code: "NOT_TAUGHT_THERE", message: "This Source has no pages on this Concept any more." });
    }
    // Chosen again, it would only have the tutor get the same pages again.
    const isAlone = (await sourcesUsed(ctx, concept)).length === 1;
    if (isAlone && choiceOn(concept)?.source === source) return null;
    const earlier = concept.chosenSources?.sources.filter((one) => one !== source) ?? [];
    await ctx.db.patch(concept._id, { chosenSources: { sources: [...earlier, source], at: Date.now() } });
    return null;
  },
});

type Choice = { source: Id<"sources">; at: number };

/** What the Learner chose for a Concept, the latest that still has pages on it. */
function choiceOn({ chosenSources, quotes }: Pick<Doc<"concepts">, "chosenSources" | "quotes">): Choice | undefined {
  if (!chosenSources) return undefined;
  const source = chosenSources.sources.findLast((one) => quotes.some((quote) => quote.source === one));
  return source && { source, at: chosenSources.at };
}

/** What to save when a Concept's pages change. If another choice counts from then on, Threads have to get its pages. */
export function withQuotes({ chosenSources, quotes: before }: Doc<"concepts">, quotes: Doc<"concepts">["quotes"]) {
  const isOther = choiceOn({ chosenSources, quotes: before })?.source !== choiceOn({ chosenSources, quotes })?.source;
  return { quotes, ...(chosenSources && isOther && { chosenSources: { ...chosenSources, at: Date.now() } }) };
}

type Quotes = Doc<"concepts">["quotes"];

/** Has the Concepts taught from a Chapter's Source that were found in it before the Learner started it. */
export async function teachFromStarted(
  ctx: MutationCtx,
  { project, source, chapter }: { project: Id<"projects">; source: Id<"sources">; chapter: Id<"chapters"> },
) {
  const taught = (await allConceptsOf(ctx, project)).filter(({ quotes }) => quotes.some((quote) => quote.chapter === chapter));
  const ids = new Set(taught.map(({ _id }) => _id));
  const { mergedInto } = await mergesIn(ctx, project);
  for (const { _id } of taught) {
    // What was merged into another is still taught from its own Source there.
    if (!mergedInto(_id).some((one) => ids.has(one._id))) await ctx.db.patch(_id, { taughtFrom: source });
  }
}

/** The Source that a Concept with these quotes is taught from: the same as before if it still can be, else the one started last. */
export async function stillTaughtFrom(ctx: QueryCtx, before: Id<"sources"> | undefined, quotes: Quotes) {
  if (quotes.some(({ source }) => source === before)) return before;
  const started = await Promise.all(
    quotes.map(async ({ source, chapter }) => ({ source, at: startedAt(await conceptsJob(ctx, chapter)) ?? 0 })),
  );
  return started.toSorted((a, b) => b.at - a.at)[0]?.source;
}

/**
 * The Sources that a Concept is taught from, its own first, then those of what was merged into it or into what it was
 * split off. Without `byChoice`, as if the Learner had never chosen.
 */
export async function sourcesUsed(ctx: QueryCtx, concept: Doc<"concepts">, { byChoice = true } = {}): Promise<Id<"sources">[]> {
  const { mergedInto, originOf } = await mergesIn(ctx, concept.project);

  const from = async (id: Id<"concepts">, choice?: Choice, until = Infinity): Promise<Id<"sources">[]> => {
    const own = choice?.source ?? sure(await ctx.db.get(id)).taughtFrom;
    const since = choice?.at ?? 0;
    const others: Id<"sources">[] = [];
    for (const { _id, at } of mergedInto(id)) {
      const other = sure(await ctx.db.get(_id));
      // One that an undo put back brings nothing of its own.
      const isBack = other.split?.from === id || other.unmatched?.undone;
      if (at >= until || at <= since || (choice && isBack)) continue;
      others.push(...(await from(_id, byChoice ? choiceOn(other) : undefined, until)));
    }
    // A half was given the choice that there was, so it holds for what the whole had by then too.
    const origin = originOf(id);
    if (origin && origin.at < until && origin.at > since) others.push(...(await from(origin.from, choice, origin.at)));
    return own ? [own, ...others] : others;
  };

  return [...new Set(await from(concept._id, byChoice ? choiceOn(concept) : undefined))];
}
