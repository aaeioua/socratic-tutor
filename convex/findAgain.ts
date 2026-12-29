/**
 * Has a Chapter's Concepts looked for again, because they came out badly. It goes through the app's list of jobs
 * like the first time, and foundConcepts.ts puts what a model finds on the map once the whole Chapter is done. Here is
 * what that does to the Concepts that the Chapter had before.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { without } from "./conceptEdits";
import { allConceptsOf, conceptsOf } from "./concepts";
import { addJob, againJob, conceptsJob, isOver, repeatJob, startedAt } from "./jobs";
import { isPutBack, mergesIn, withHolders } from "./merges";
import { requireChapter, requireOwner, requireSource } from "./owner";
import { clearLinks, touchedIn } from "./sourceRemoval";
import { sourcesUsed, withQuotes } from "./taughtFrom";

type Concept = Doc<"concepts">;
type Quote = Concept["quotes"][number];
type OfChapter = { project: Id<"projects">; chapter: Id<"chapters"> };

/** How many of a Chapter's Concepts stay whatever is found, and how many go if they aren't found again. */
export const counts = query({
  args: { chapter: v.id("chapters") },
  returns: v.object({ going: v.number(), staying: v.number() }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id: chapter, source } = await requireChapter(ctx, owner, args.chapter);
    const { project } = await requireSource(ctx, owner, source);
    const going = (await onlyFoundIn(ctx, { project, chapter })).length;
    return { going, staying: (await taughtIn(ctx, { project, chapter })).length - going };
  },
});

/** Looks for a Chapter's Concepts again, or goes on with that now if it waits or failed. Until it is done, the map stays as it is. */
export const start = mutation({
  args: { chapter: v.id("chapters") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id: chapter, source, conceptsFound } = await requireChapter(ctx, owner, args.chapter);
    const { project } = await requireSource(ctx, owner, source);
    if (!conceptsFound) {
      throw new ConvexError({ code: "NOT_FOUND_YET", message: "This chapter's concepts haven't been found yet." });
    }
    const job = await againJob(ctx, chapter);
    if (job?.status === "paused" || job?.status === "failed") await repeatJob(ctx, job);
    if (job && job.status !== "done") return null;
    if (job) await ctx.db.delete(job._id);
    await addJob(ctx, { owner, project, source }, { kind: "find_concepts", chapter, again: true });
    return null;
  },
});

/** Puts away what the Learner was told of how it went. */
export const dismiss = mutation({
  args: { chapter: v.id("chapters") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { _id } = await requireChapter(ctx, await requireOwner(ctx), args.chapter);
    const job = await againJob(ctx, _id);
    if (job && isOver(job)) await ctx.db.delete(job._id);
    return null;
  },
});

/** The Concepts on the map that a Chapter teaches. */
export async function taughtIn(ctx: QueryCtx, { project, chapter }: OfChapter) {
  return (await conceptsOf(ctx, project)).filter(({ quotes }) => quotes.some((quote) => quote.chapter === chapter));
}

/**
 * Attaches a Chapter's pages to the Concepts that it was matched to, and to those that these were merged into. If it
 * was looked through again, they take the place of the ones that the Concept had from it.
 */
export async function attachPages(
  ctx: MutationCtx,
  { project, source, chapter, isAgain }: OfChapter & { source: Id<"sources">; isAgain: boolean },
  matched: ({ concept: Id<"concepts"> } & Omit<Quote, "source" | "chapter">)[],
) {
  const found = Map.groupBy(matched, ({ concept }) => concept);
  const old = new Map<Id<"concepts">, Quote[]>();
  // Each Concept that gets pages, with the matched ones that it gets them from.
  const from = new Map<Id<"concepts">, Id<"concepts">[]>();
  for (const id of found.keys()) {
    const holders = await withHolders(ctx, id);
    if (isAgain) old.set(id, await ownQuotes(ctx, sure(holders[0]), chapter));
    for (const { _id } of holders) from.set(_id, [...(from.get(_id) ?? []), id]);
  }

  const started = startedAt(await conceptsJob(ctx, chapter)) ?? 0;
  for (const [id, ids] of from) {
    const holder = sure(await ctx.db.get(id));
    const { quotes, taughtFrom } = holder;
    const added = ids.flatMap((one) => sure(found.get(one)).map(({ concept: _, ...taught }) => ({ source, chapter, ...taught })));
    const now = inPlaceOf(quotes, ids.flatMap((one) => old.get(one) ?? []), added);
    const others = await Promise.all(quotes.map((quote) => conceptsJob(ctx, quote.chapter)));
    // A Chapter that was put off can be done after one that was started later.
    const isLatest = others.every((other) => (startedAt(other) ?? 0) <= started);
    const isNew = !quotes.some((quote) => quote.chapter === chapter);
    // A Thread was told that there are none, or has the old ones.
    const isOther = quotes.length === 0 || (isAgain && !isNew && (await sourcesUsed(ctx, holder)).includes(source) && !hasSamePages(quotes, now, source));
    await ctx.db.patch(id, {
      ...withQuotes(holder, now),
      // What was merged into another is still taught from its own Source there.
      taughtFrom: isLatest && isNew && found.has(id) ? source : taughtFrom,
      ...(isOther && { pagesChangedAt: Date.now() }),
    });
  }
}

/** The quotes that a Concept has from a Chapter, without those that came with a merge. */
async function ownQuotes(ctx: QueryCtx, { _id, project, quotes }: Concept, chapter: Id<"chapters">) {
  const { mergedInto } = await mergesIn(ctx, project);
  const merged = await Promise.all(mergedInto(_id).map(async (one) => sure(await ctx.db.get(one._id))));
  // One that an undo put back has the same quotes, not more of them.
  const others = merged.filter((one) => !isPutBack(one, _id)).flatMap((one) => one.quotes);
  return without(quotes, others).filter((quote) => quote.chapter === chapter);
}

/** Puts new quotes where the old ones were. The first says which Chapter a Concept was found in, so new ones without old go last. */
function inPlaceOf(quotes: Quote[], old: Quote[], added: Quote[]) {
  const left = without(quotes, old);
  const first = quotes.findIndex((quote, i) => quote !== left[i]);
  return first < 0 ? [...quotes, ...added] : left.toSpliced(first, 0, ...added);
}

function hasSamePages(before: Quote[], now: Quote[], source: Id<"sources">) {
  const [a, b] = [before, now].map((quotes) => new Set(quotes.filter((one) => one.source === source).flatMap(({ pages }) => pages)));
  return sure(a).symmetricDifference(sure(b)).size === 0;
}

/** Takes the Concepts off the map that a Chapter had and wasn't matched to again, if nothing else keeps them. Returns them. */
export async function removeUnfound(ctx: MutationCtx, of: OfChapter, matched: Id<"concepts">[]) {
  const found = new Set(matched);
  const gone = new Set((await onlyFoundIn(ctx, of)).map(({ _id }) => _id).filter((id) => !found.has(id)));
  for (const id of gone) await ctx.db.delete(id);
  if (gone.size > 0) await clearLinks(ctx, of.project, gone, new Set());
  return gone;
}

/**
 * The Concepts that only this Chapter keeps on the map: no other one teaches them, they weren't drafted for a goal, the
 * Learner never answered, corrected or edited them, and no Thread is on them.
 */
async function onlyFoundIn(ctx: QueryCtx, { project, chapter }: OfChapter) {
  const isTouched = await touchedIn(ctx, project);
  const inUse = await inThreads(ctx, project);
  const only: Concept[] = [];
  for (const one of await allConceptsOf(ctx, project)) {
    if (one.drafted || one.quotes.length === 0 || one.quotes.some((quote) => quote.chapter !== chapter)) continue;
    if (!inUse.has(one._id) && !(await isTouched(one))) only.push(one);
  }
  return only;
}

/** The Concepts that a Thread is on, is to go to, or goes back to if its last message is edited. An open question is on one of these. */
async function inThreads(ctx: QueryCtx, project: Id<"projects">) {
  const ids = new Set<Id<"concepts"> | undefined>();
  for await (const { concept, chosen, before } of ctx.db.query("threads").withIndex("by_project", (q) => q.eq("project", project))) {
    for (const id of [concept, chosen, before?.concept, before?.chosen]) ids.add(id);
  }
  // Or that a reply which is being written goes to.
  for await (const { thread, n, pagesOf } of ctx.db.query("messages").withIndex("by_writing", (q) => q.gt("writing.attempt", undefined))) {
    const answered = await ctx.db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread).lt("n", n)).order("desc").first();
    ids.add(pagesOf);
    ids.add(answered?.next?.concept);
  }
  return ids;
}
