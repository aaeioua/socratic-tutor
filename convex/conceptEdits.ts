/**
 * The Learner's edits of a Concept. Each is saved with an entry in the log, by which the
 * Concept's record is worked out again and the edit can be undone. The rules are in edits.ts,
 * and those for what it needs in loops.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { bridge, isKept } from "./bridges";
import { sure } from "./checks";
import { allLinksOf, betweenConcepts, foundIn, linksBetweenShown, linksOf, savedLinksOf } from "./concepts";
import { isTaught } from "./bookList";
import { canFrom, changed, halvesOf, movedBy, takingBack } from "./edits";
import type { Change, Dropped, Pairs } from "./edits";
import { addToLog, lastEditIn, ownLog, saveStanding } from "./learnerModel";
import { isSame, loopIn, unfit } from "./loops";
import type { Link } from "./loops";
import { lastMessage } from "./messages";
import { PRIOR } from "./mastery";
import { conceptNow, matchesOf, mergesIn } from "./merges";
import { requireChapter, requireConcept, requireConceptOrDeleted, requireOwner } from "./owner";
import { checkedName } from "./projects";
import { isUnfinished } from "./reply";
import schema from "./schema";
import { stillTaughtFrom, withQuotes } from "./taughtFrom";
import { saveApart } from "./turn";

const MAX_PART_LENGTH = 300;
const MAX_THREADS = 2000;

const concept = v.id("concepts");
const { id: part } = schema.tables.concepts.validator.fields.parts.element.fields;
const { pairs } = schema.tables.concepts.validator.fields.merged.fields;
/** A Concept, one to merge into it, and which Parts of that are taken for the same as one of its own. */
export const toMerge = { concept, other: concept, pairs };
/** A Concept, and which of its Parts go to a new one. */
export const toSplit = { concept, moved: v.array(part) };
/** A Concept, and a Chapter that was matched to it. */
export const toUnmatch = { concept, chapter: v.id("chapters") };

export const rename = mutation({
  args: { concept, name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const to = checkedName(onOneLine(args.name), "Concept");
    if (to !== concept.name) await edit(ctx, concept, { does: "rename", from: concept.name, to });
    return null;
  },
});

/** Has a Part say the same in other words, so its answers stay. */
export const reword = mutation({
  args: { concept, part, text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const { id, text: from } = requirePart(concept, args.part);
    const to = checkedPart(args.text);
    if (to !== from) await edit(ctx, concept, { does: "reword", part: id, from, to });
    return null;
  },
});

export const addPart = mutation({
  args: { concept, text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const text = checkedPart(args.text);
    await edit(ctx, concept, { does: "add", part: crypto.randomUUID(), text, place: concept.parts.length });
    return null;
  },
});

/** Removes a Part. A question that is open on it is dropped with the Learner's next message in that Thread. */
export const removePart = mutation({
  args: { concept, part },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const { id, text } = requirePart(concept, args.part);
    if (concept.parts.length === 1) {
      throw new ConvexError({ code: "LAST_PART", message: "A Concept needs at least one Part." });
    }
    await edit(ctx, concept, { does: "remove", part: id, text, place: concept.parts.findIndex((one) => one.id === id) });
    return null;
  },
});

/** Has a Concept need another one of its Project. The app drops its own links that this would close a loop with. */
export const addPrerequisite = mutation({
  args: { concept, prerequisite: concept },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const { _id: prerequisite, project } = await requireOwn(ctx, args.prerequisite);
    if (project !== concept.project) {
      throw new ConvexError({ code: "OTHER_PROJECT", message: "This Concept is in another Project." });
    }
    if (prerequisite === concept._id) {
      throw new ConvexError({ code: "NEEDS_ITSELF", message: "A Concept can't need itself." });
    }
    const added = { concept: concept._id, prerequisite };
    // One that stands for a way through deleted Concepts makes room for the Learner's own.
    if (betweenConcepts(await linksOf(ctx, project)).some((one) => !one.bridge && isSame(one, added))) return null;
    await refuseLoop(ctx, project, added);
    const link = await ctx.db.insert("links", {
      owner: concept.owner,
      project,
      concept: concept._id,
      prerequisite: { concept: prerequisite },
      reason: "",
      quote: "",
      addedBy: "learner",
    });
    const dropped = await settle(ctx, project);
    await edit(ctx, concept, { does: "link", link, prerequisite: { concept: prerequisite }, dropped });
    return null;
  },
});

/** Removes what a Concept needs. No Chapter adds it again. */
export const removePrerequisite = mutation({
  args: { concept, prerequisite: v.union(v.object({ concept }), v.object({ idea: v.string(), section: v.string() })) },
  returns: v.null(),
  handler: async (ctx, { prerequisite: needed, ...args }) => {
    const concept = await requireOwn(ctx, args.concept);
    const isIt = ({ concept: id, prerequisite }: Doc<"links">) => {
      if (id !== concept._id) return false;
      if ("concept" in prerequisite) return "concept" in needed && prerequisite.concept === needed.concept;
      return "idea" in needed && prerequisite.idea === needed.idea && prerequisite.section === needed.section;
    };
    const link = (await linksOf(ctx, concept.project)).find(isIt);
    if (!link) throw new ConvexError({ code: "NO_LINK", message: "This has been removed." });
    const same = (await linksBetweenShown(ctx, concept.project)).filter((one) => isIt(one) && !one.gone && one._id !== link._id);
    const also = same.map(({ _id }) => _id);
    for (const id of [link._id, ...also]) await ctx.db.patch(id, { gone: "removed" });
    const dropped = await settle(ctx, concept.project);
    await edit(ctx, concept, {
      does: "unlink",
      link: link._id,
      prerequisite: link.prerequisite,
      dropped,
      ...(also.length > 0 && { also }),
    });
    return null;
  },
});

/**
 * Deletes a Concept. It keeps all it has, out of sight. What needed it now needs what it needed.
 * A Thread leaves it with the Learner's next message there.
 */
export const remove = mutation({
  args: { concept },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    await ctx.db.patch(concept._id, { deleted: true });
    await edit(ctx, concept, { does: "delete", dropped: await settle(ctx, concept.project) });
    return null;
  },
});

/**
 * Merges another Concept into this one, which keeps its name and gets the other's Parts, answers, pages and
 * links. The other keeps all it has, out of sight, for when this is undone.
 */
export const merge = mutation({
  args: toMerge,
  returns: v.null(),
  handler: async (ctx, args) => {
    const { concept, other } = await requireMerge(ctx, args);
    await ctx.db.patch(other._id, { merged: { into: concept._id, pairs: args.pairs, at: Date.now() } });
    await refuseOwnLoops(ctx, concept.project, "Not merged");
    await ctx.db.patch(concept._id, { quotes: [...concept.quotes, ...other.quotes] });
    const dropped = await settle(ctx, concept.project);
    await edit(ctx, concept, mergeOf(other, args.pairs, dropped));
    return null;
  },
});

/** The two Concepts of a merge, or a refusal if they can't be merged like this. */
export async function requireMerge(ctx: QueryCtx, args: { concept: Id<"concepts">; other: Id<"concepts">; pairs: Pairs }) {
  const concept = await requireOwn(ctx, args.concept);
  const other = await requireOwn(ctx, args.other);
  if (concept.project !== other.project) {
    throw new ConvexError({ code: "OTHER_PROJECT", message: "This Concept is in another Project." });
  }
  if (concept._id === other._id) {
    throw new ConvexError({ code: "SAME_CONCEPT", message: "A Concept can't be merged with itself." });
  }
  if (!isTaught(concept) || !isTaught(other)) {
    throw new ConvexError({ code: "NOT_READY", message: "These Concepts can't be merged yet." });
  }
  const isPart = ({ parts }: Doc<"concepts">, id: string) => parts.some((one) => one.id === id);
  if (!args.pairs.every(({ part, same }) => isPart(other, part) && isPart(concept, same))) {
    throw new ConvexError({ code: "NO_PART", message: "A Part has been removed since. Choose the Concept again." });
  }
  if (new Set(args.pairs.map(({ part }) => part)).size < args.pairs.length) {
    throw new ConvexError({ code: "PAIRED_TWICE", message: "A Part can be the same as one other only." });
  }
  return { concept, other };
}

/** What merging a Concept changes on the one that it goes into. */
export function mergeOf({ _id, name, parts }: Doc<"concepts">, pairs: Pairs, dropped: Dropped = []) {
  return { does: "merge" as const, other: _id, name, parts, pairs, dropped };
}

/**
 * Splits a Concept: these Parts go to a new one, with their answers. Both have the pages and the links, and
 * start from the estimate that there was.
 */
export const split = mutation({
  args: { ...toSplit, name: v.string() },
  returns: v.id("concepts"),
  handler: async (ctx, args) => {
    const { concept, moving } = await requireSplit(ctx, args);
    const name = checkedName(onOneLine(args.name), "Concept");
    const { _id, owner, project, can, parts, quotes, taughtFrom, chosenSources, pagesChangedAt, status, estimate, drafted, fromThread } = concept;
    const moved = moving.map(({ id }) => id);
    const other = await ctx.db.insert("concepts", {
      owner,
      project,
      name,
      can: canFrom(moving),
      parts: moving,
      quotes,
      drafted,
      fromThread,
      taughtFrom,
      chosenSources,
      pagesChangedAt,
      status,
      estimate,
      split: { from: _id, parts: moved, at: Date.now() },
    });
    await copyLinks(ctx, concept, other);
    const dropped = await settle(ctx, project);
    await edit(ctx, concept, { does: "split", other, name, moved, parts, can, quotes, dropped });
    await takeThreadsApart(ctx, concept);
    return other;
  },
});

/** The Concept of a split with the Parts of each half, or a refusal if it can't be split like this. */
export async function requireSplit(ctx: QueryCtx, args: { concept: Id<"concepts">; moved: string[] }) {
  const concept = await requireOwn(ctx, args.concept);
  for (const id of args.moved) requirePart(concept, id);
  const { kept, moving } = halvesOf({ parts: concept.parts, moved: args.moved });
  if (kept.length === 0 || moving.length === 0) {
    throw new ConvexError({ code: "EMPTY_HALF", message: "Each of the two Concepts needs at least one Part." });
  }
  return { concept, kept, moving };
}

/**
 * Gives a new Concept the links of the one that it is split off, also those that are gone, so that no Chapter
 * adds one again that the Learner removed. Those past deleted Concepts are made by `settle`.
 */
async function copyLinks(ctx: MutationCtx, { _id, project }: Doc<"concepts">, other: Id<"concepts">) {
  for (const { _id: copyOf, _creationTime, concept, prerequisite, ...link } of await allLinksOf(ctx, project)) {
    if (isKept(link)) continue;
    if (concept === _id) await ctx.db.insert("links", { ...link, concept: other, prerequisite, copyOf });
    else if ("concept" in prerequisite && prerequisite.concept === _id) {
      await ctx.db.insert("links", { ...link, concept, prerequisite: { concept: other }, copyOf });
    }
  }
}

/** The copies of a link that splits have made, also of those copies. */
async function copiesOf(ctx: QueryCtx, project: Id<"projects">, link: Id<"links">) {
  const all = await savedLinksOf(ctx, project);
  const copies: Doc<"links">[] = [];
  const from = new Set([link]);
  // A set goes on to what is added to it on the way.
  for (const id of from) {
    for (const one of all.filter(({ copyOf }) => copyOf === id)) {
      copies.push(one);
      from.add(one._id);
    }
  }
  return copies;
}

/**
 * Has a Chapter's version of a Concept be one of its own, which a model has written, because the two aren't the
 * same. It gets the Chapter's pages and links, and no answers. The Chapter isn't matched to the old one again.
 */
export const unmatch = internalMutation({
  args: { ...toUnmatch, name: v.string(), can: v.string(), parts: v.array(v.string()) },
  returns: v.id("concepts"),
  handler: async (ctx, { can, parts, ...args }) => {
    const { concept, chapter, matched } = await requireMatch(ctx, args);
    const { _id, owner, project, quotes, taughtFrom: from } = concept;
    const name = onOneLine(args.name);
    const other = await ctx.db.insert("concepts", {
      owner,
      project,
      name,
      can: onOneLine(can),
      parts: parts.map((text) => ({ id: crypto.randomUUID(), text: onOneLine(text) })),
      quotes: matched,
      taughtFrom: chapter.source,
      status: "not_started",
      estimate: PRIOR,
      unmatched: { from: _id, chapter: chapter._id, at: Date.now() },
    });
    const left = quotes.filter((one) => one.chapter !== chapter._id);
    const to = await stillTaughtFrom(ctx, from, left);
    await ctx.db.patch(_id, { quotes: left, taughtFrom: to });
    const links = await moveLinks(ctx, concept, chapter._id, other);
    const dropped = await settle(ctx, project);
    await edit(ctx, concept, { does: "unmatch", other, name, chapter: chapter._id, quotes, taughtFrom: { from, to }, links, dropped });
    return other;
  },
});

/** A Concept with a Chapter that was matched to it, and the quotes from that, or a refusal if it isn't. */
export async function requireMatch(ctx: QueryCtx, args: { concept: Id<"concepts">; chapter: Id<"chapters"> }) {
  const concept = await requireOwn(ctx, args.concept);
  const chapter = await requireChapter(ctx, concept.owner, args.chapter);
  if (!(await matchesOf(ctx, concept)).includes(chapter._id)) {
    throw new ConvexError({ code: "NO_MATCH", message: "This Chapter isn't matched to this Concept any more." });
  }
  return { concept, chapter, matched: concept.quotes.filter((one) => one.chapter === chapter._id) };
}

/**
 * Gives a new Concept the links that a Chapter gave the one that had been matched to it. One that the Learner
 * removed stays, so that it isn't added again. Returns them with the Concept that each had.
 */
async function moveLinks(ctx: MutationCtx, { _id, project }: Doc<"concepts">, chapter: Id<"chapters">, other: Id<"concepts">) {
  const { conceptNow } = await mergesIn(ctx, project);
  const isOnIt = (id?: Id<"concepts">) => id !== undefined && conceptNow(id) === _id;
  const moved: Extract<Change, { does: "unmatch" }>["links"] = [];
  for (const { _id: link, concept, prerequisite, addedBy, bridge, gone, givenBy, drafted } of await savedLinksOf(ctx, project)) {
    if (addedBy !== "app" || bridge || drafted || gone === "removed") continue;
    const needed = "concept" in prerequisite ? prerequisite.concept : undefined;
    if (isOnIt(concept) === isOnIt(needed)) continue;
    const far = isOnIt(concept) ? needed : concept;
    // Of two Concepts, one was new when a Chapter linked them. If this one was matched, that was the other.
    const farOne = far && (await ctx.db.get(far));
    const from = givenBy ?? (farOne ? foundIn(farOne) : undefined);
    if (from !== chapter) continue;
    if (isOnIt(concept)) {
      await ctx.db.patch(link, { concept: other });
      moved.push({ link, end: "concept", was: concept });
    } else if (needed) {
      await ctx.db.patch(link, { prerequisite: { concept: other } });
      moved.push({ link, end: "prerequisite", was: needed });
    }
  }
  return moved;
}

/** Has a deleted Concept back as it was, but for links that would close a loop by now. */
export const bringBack = mutation({
  args: { concept },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireConceptOrDeleted(ctx, await requireOwner(ctx), args.concept);
    // It is back already, for example from another tab.
    if (!concept.deleted) return null;
    // A deleted Concept can't be edited, so this is what deleted it.
    const last = sure(lastEditIn(await ownLog(ctx, concept._id)));
    const before = "dropped" in last.change ? last.change.dropped.map(({ link }) => link) : [];
    await ctx.db.patch(concept._id, { deleted: undefined });
    const closing = await dropClosing(ctx, concept);
    const dropped = await settle(ctx, concept.project, [...before, ...closing]);
    await save(ctx, concept, { type: "undo", edit: last._id, change: takingBack(last.change, dropped) });
    return null;
  },
});

/** Takes back the latest edit that hasn't been undone. It is given, so that pressing twice doesn't undo two. */
export const undo = mutation({
  args: { concept, edit: v.id("log") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireOwn(ctx, args.concept);
    const last = lastEditIn(await ownLog(ctx, concept._id));
    if (last?._id !== args.edit) {
      throw new ConvexError({ code: "NOT_LATEST", message: "This isn't the latest edit any more." });
    }
    const { change } = last;
    let dropped: Dropped = [];
    if (change.does === "link" || change.does === "unlink") {
      if (change.does === "link") {
        for (const { _id } of await copiesOf(ctx, concept.project, change.link)) await ctx.db.delete(_id);
        await ctx.db.delete(change.link);
      } else await restoreLink(ctx, concept.project, change);
    }
    if (change.does === "merge") await takeApart(ctx, concept, last);
    if (change.does === "split") await rejoin(ctx, concept, change);
    if (change.does === "unmatch") await matchAgain(ctx, concept, change);
    if ("dropped" in change) dropped = await settle(ctx, concept.project, change.dropped.map(({ link }) => link));
    await save(ctx, concept, { type: "undo", edit: last._id, change: takingBack(last.change, dropped) });
    if (change.does === "merge") await takeThreadsApart(ctx, concept);
    return null;
  },
});

/**
 * Brings back the Concept that was merged into this one. An answer given since went to the Concept that
 * has its Part, and so does the Learner's word.
 */
async function takeApart(ctx: MutationCtx, concept: Doc<"concepts">, { _id, change }: { _id: Id<"log">; change: Change }) {
  if (change.does !== "merge") return;
  const other = sure(await ctx.db.get(change.other));
  await ctx.db.patch(other._id, { merged: undefined });
  const quotes = without(concept.quotes, other.quotes);
  await ctx.db.patch(concept._id, {
    ...withQuotes(concept, quotes),
    taughtFrom: await stillTaughtFrom(ctx, concept.taughtFrom, quotes),
    // Its Source was removed while it had the other's pages.
    ...(quotes.length === 0 && { pagesChangedAt: Date.now() }),
  });

  const moved = new Set(movedBy(change).map(({ id }) => id));
  const log = await ownLog(ctx, concept._id);
  for (const { _id: said, at, entry } of log.slice(log.findIndex((one) => one._id === _id))) {
    if (entry.type !== "correction") continue;
    const parts = entry.parts.filter((id) => moved.has(id));
    if (parts.length === 0) continue;
    const copy = { ...entry, parts, copyOf: entry.copyOf ?? said };
    await ctx.db.insert("log", { owner: other.owner, project: other.project, concept: other._id, at, entry: copy });
  }
  await saveStanding(ctx, { ...other, merged: undefined }, await mergesIn(ctx, other.project));
}

/**
 * Has the Concept that was split off this one be part of it again, with the pages that it got and what the Learner
 * said of it since, but for which Source it is taught from. The answers are logged on the whole already. What refers to it keeps its ID.
 */
async function rejoin(ctx: MutationCtx, concept: Doc<"concepts">, { other: id, quotes: shared = [] }: Extract<Change, { does: "split" }>) {
  const other = sure(await ctx.db.get(id));
  await refuseChanged(ctx, other, "The split");
  await ctx.db.patch(id, { merged: { into: concept._id, pairs: [], at: Date.now() }, chosenSources: undefined });
  // Where a Chapter's Concepts were found again, one of the two may still have the pages that the other got new ones for.
  const isReplaced = (one: Doc<"concepts">["quotes"][number], half: Doc<"concepts">) =>
    shared.some((old) => isSameQuote(old, one)) && !half.quotes.some((now) => isSameQuote(now, one));
  const kept = concept.quotes.filter((one) => !isReplaced(one, other));
  const added = without(other.quotes, concept.quotes).filter((one) => !isReplaced(one, concept));
  await ctx.db.patch(concept._id, { quotes: [...kept, ...added] });
  await takeCopiesAway(ctx, other);
  for (const { _id: said, at, entry } of await ownLog(ctx, id)) {
    if (entry.type !== "correction") continue;
    const copy = { ...entry, copyOf: entry.copyOf ?? said };
    await ctx.db.insert("log", { owner: concept.owner, project: concept.project, concept: concept._id, at, entry: copy });
  }
}

/**
 * Has the Chapter's version be part of this one again, with the pages and links that either has got since. What
 * refers to it keeps its ID.
 */
async function matchAgain(ctx: MutationCtx, concept: Doc<"concepts">, change: Extract<Change, { does: "unmatch" }>) {
  const other = sure(await ctx.db.get(change.other));
  await refuseAnswered(ctx, concept, other);
  await refuseWhileWriting(ctx, other);
  await refuseChanged(ctx, other, "This");
  // One of their Sources can have been removed since.
  const before: Doc<"concepts">["quotes"] = [];
  const now = [...concept.quotes, ...other.quotes];
  for (const quote of change.quotes) {
    // Its page may have been read again since, and the words found on another.
    const same = now.find((one) => isSameQuote(one, quote));
    // Or the Chapter's Concepts were found again, and there are others in its place.
    const inPlace = now.filter((one) => one.chapter === quote.chapter && !before.includes(one) && !change.quotes.some((old) => isSameQuote(one, old)));
    before.push(...(same ? [same] : inPlace));
  }
  const own = [...before, ...without(concept.quotes, before)];
  const quotes = [...own, ...without(other.quotes, own)];
  const from = concept.taughtFrom === change.taughtFrom.to ? change.taughtFrom.from : concept.taughtFrom;
  const taughtFrom = await stillTaughtFrom(ctx, from, quotes);
  await ctx.db.patch(other._id, {
    merged: { into: concept._id, pairs: [], at: Date.now() },
    unmatched: { ...sure(other.unmatched), undone: true },
    taughtFrom,
    chosenSources: undefined,
  });
  await ctx.db.patch(concept._id, { quotes, taughtFrom });
  for (const { link, end, was } of change.links) {
    if (await ctx.db.get(link)) await ctx.db.patch(link, end === "concept" ? { concept: was } : { prerequisite: { concept: was } });
  }
  await refuseOwnLoops(ctx, concept.project, "Not undone");
}

/** Refuses to match a Chapter again once its version has answers, which no Part of the old Concept could have. */
async function refuseAnswered(ctx: QueryCtx, { name }: Doc<"concepts">, other: Doc<"concepts">) {
  const log = await ownLog(ctx, other._id);
  if (!log.some(({ entry }) => entry.type === "result" || entry.type === "correction")) return;
  throw new ConvexError({
    code: "ANSWERED",
    message: `This can't be undone any more, because “${other.name}” has a record of its own by now. Merge it into “${name}” instead.`,
  });
}

/** Refuses to match a Chapter again while a reply is being written on its version, because that may judge an answer. */
async function refuseWhileWriting(ctx: QueryCtx, { _id, project, name }: Doc<"concepts">) {
  const { conceptNow } = await mergesIn(ctx, project);
  for (const { _id: thread, concept, before } of await latestThreads(ctx, project)) {
    if (![concept, before?.concept].some((id) => id && conceptNow(id) === _id)) continue;
    const last = await lastMessage(ctx, thread);
    if (last && isUnfinished(last)) {
      const message = `This can't be undone while the tutor is writing a reply on “${name}”. Try again when it is done.`;
      throw new ConvexError({ code: "STILL_WRITING", message });
    }
  }
}

/** Leaves only the whole's own links. What needs one half, because the Learner removed its link to the other, needs the whole. */
async function takeCopiesAway(ctx: MutationCtx, { _id, project }: Doc<"concepts">) {
  for (const { _id: copy, concept, prerequisite, gone, copyOf } of await savedLinksOf(ctx, project)) {
    const isItsOwn = concept === _id || ("concept" in prerequisite && prerequisite.concept === _id);
    const original = isItsOwn && copyOf && (await ctx.db.get(copyOf));
    if (!original) continue;
    if (!gone && original.gone === "removed") await ctx.db.patch(original._id, { gone: undefined });
    await ctx.db.delete(copy);
  }
}

/** Refuses to undo what made a new Concept if that was changed since, because that has to be undone first. */
async function refuseChanged(ctx: QueryCtx, other: Doc<"concepts">, undoing: string) {
  const refusal = (what: string) =>
    new ConvexError({ code: "HALF_CHANGED", message: `${undoing} can't be undone yet, because ${what} first.` });
  if (other.merged) {
    const { name } = await conceptNow(ctx, other);
    throw refusal(`“${other.name}” has been merged into “${name}”. Undo that`);
  }
  if (other.deleted) throw refusal(`you have deleted “${other.name}”. Bring it back`);
  if (lastEditIn(await ownLog(ctx, other._id))) throw refusal(`“${other.name}” has been edited since. Undo that`);
}

async function latestThreads(ctx: QueryCtx, project: Id<"projects">) {
  return await ctx.db
    .query("threads")
    .withIndex("by_project", (q) => q.eq("project", project))
    .order("desc")
    .take(MAX_THREADS);
}

/** Has each open question go to the Concept that has its Part, now that a merge is undone or this one is split. */
async function takeThreadsApart(ctx: MutationCtx, concept: Doc<"concepts">) {
  const { conceptNow } = await mergesIn(ctx, concept.project);
  const isOnIt = (id?: Id<"concepts">) => id !== undefined && conceptNow(id) === concept._id;
  for (const thread of await latestThreads(ctx, concept.project)) {
    if (isOnIt(thread.concept) || isOnIt(thread.before?.concept) || thread.review) {
      const last = await lastMessage(ctx, thread._id);
      // A reply that is being written goes by the Concept as it was, so its Thread follows when that ends.
      if (!last || !isUnfinished(last)) await saveApart(ctx, thread);
    }
  }
}

/** Whether two quotes are the same, wherever the words were found. */
function isSameQuote(a: Doc<"concepts">["quotes"][number], b: Doc<"concepts">["quotes"][number]) {
  return a.chapter === b.chapter && a.words === b.words && a.pages.join() === b.pages.join();
}

/** The first list without what is in the second, each as often as it is there. */
export function without<One>(all: One[], some: One[]) {
  const left = some.map((one) => JSON.stringify(one));
  // From the end, because the others were added there.
  return all
    .toReversed()
    .filter((one) => {
      const place = left.indexOf(JSON.stringify(one));
      if (place >= 0) left.splice(place, 1);
      return place < 0;
    })
    .toReversed();
}

async function requireOwn(ctx: QueryCtx, id: Id<"concepts">) {
  return await requireConcept(ctx, await requireOwner(ctx), id);
}

function requirePart({ parts }: Doc<"concepts">, id: string) {
  const part = parts.find((one) => one.id === id);
  if (!part) throw new ConvexError({ code: "NO_PART", message: "This Part has been removed." });
  return part;
}

function checkedPart(text: string) {
  const clean = onOneLine(text);
  if (clean === "") throw new ConvexError({ code: "PART_EMPTY", message: "A Part can't be empty." });
  if (clean.length > MAX_PART_LENGTH) {
    throw new ConvexError({ code: "PART_TOO_LONG", message: `Use ${MAX_PART_LENGTH} characters or fewer.` });
  }
  return clean;
}

/** The tutor gets names and Parts in lists, with one on each line. */
function onOneLine(text: string) {
  return text.trim().replaceAll(/\s+/g, " ");
}

async function edit(ctx: MutationCtx, concept: Doc<"concepts">, change: Change) {
  await save(ctx, concept, { type: "edit", change });
}

async function save(ctx: MutationCtx, concept: Doc<"concepts">, entry: Extract<Doc<"log">["entry"], { change: Change }>) {
  const now = changed(concept, entry.change);
  await ctx.db.patch(concept._id, now);
  await addToLog(ctx, { ...concept, ...now }, Date.now(), entry);
}

/** Refuses a link of the Learner's that would close a loop with their others. */
async function refuseLoop(ctx: QueryCtx, project: Id<"projects">, added: Link) {
  const ofLearner = betweenConcepts(await linksOf(ctx, project)).filter(({ addedBy }) => addedBy === "learner");
  const loop = loopIn(ofLearner, added);
  if (loop) throw await loopRefusal(ctx, loop, "Not saved");
}

/** Refuses to make one Concept of two if the Learner's own links then close a loop. */
async function refuseOwnLoops(ctx: QueryCtx, project: Id<"projects">, what: string) {
  const ofLearner = betweenConcepts(await linksOf(ctx, project)).filter(({ addedBy }) => addedBy === "learner");
  for (const [i, link] of ofLearner.entries()) {
    const loop = loopIn(ofLearner.slice(0, i), link);
    if (loop) throw await loopRefusal(ctx, loop, what);
  }
}

async function loopRefusal(ctx: QueryCtx, loop: Id<"concepts">[], what: string) {
  const [first, second, ...others] = await Promise.all(loop.map(async (id) => `“${sure(await ctx.db.get(id)).name}”`));
  const circle = [`${first} needs ${second}`, ...others.map((name) => `which needs ${name}`)].join(", ");
  return new ConvexError({
    code: "LOOP",
    message: `${what}, because your own links would go round in a circle: ${circle}. Remove one of them first.`,
  });
}

/** Puts a link that the Learner removed back on the map, for both halves if a Concept was split since. */
async function restoreLink(ctx: MutationCtx, project: Id<"projects">, { link, also = [] }: Extract<Change, { does: "unlink" }>) {
  await restoreOne(ctx, project, link, also);
  for (const one of [link, ...also]) for (const { _id } of await copiesOf(ctx, project, one)) await restoreOne(ctx, project, _id);
}

async function restoreOne(ctx: MutationCtx, project: Id<"projects">, id: Id<"links">, also: Id<"links">[] = []) {
  const link = await ctx.db.get(id);
  // It was an idea, and its Chapter turned out to have no Concept for it.
  if (!link) return;
  const [added] = betweenConcepts((await allLinksOf(ctx, project)).filter(({ _id }) => _id === id));
  // Two ideas can have turned out to be the same Concept.
  if (added && betweenConcepts(await linksOf(ctx, project)).some((one) => isSame(one, added))) return;
  if (added?.addedBy === "learner") await refuseLoop(ctx, project, added);
  for (const one of [id, ...also]) if (await ctx.db.get(one)) await ctx.db.patch(one, { gone: undefined });
}

/**
 * Drops the Learner's own links of a Concept that is back if they close a loop with those that the
 * Learner has added since. Returns them.
 */
async function dropClosing(ctx: MutationCtx, { _id, project }: Doc<"concepts">) {
  const ofLearner = betweenConcepts(await linksOf(ctx, project)).filter(({ addedBy }) => addedBy === "learner");
  const isBack = ({ concept, prerequisite }: Link) => concept === _id || prerequisite === _id;
  const closing = unfit(ofLearner.filter(isBack), ofLearner.filter((one) => !isBack(one)));
  for (const one of closing) await ctx.db.patch(one._id, { gone: "dropped" });
  return closing.map(({ _id }) => _id);
}

/**
 * Has what needs a deleted Concept need what that needed. Then drops the app's links that close a loop,
 * the newest in each, and has those back that no longer do, also the Learner's from `dropClosing`. After a
 * merge, one that only repeats another is dropped too, without a word, until that is undone.
 * Returns the ones that this change took off the map, or that were `expected` back in vain.
 */
export async function settle(ctx: MutationCtx, project: Id<"projects">, expected: Id<"links">[] = []): Promise<Dropped> {
  await bridge(ctx, project);
  const all = betweenConcepts(await linksBetweenShown(ctx, project));
  const others = all.filter(({ gone }) => gone !== "dropped");
  const ofLearner = others.filter(({ addedBy, gone }) => addedBy === "learner" && !gone);
  const mayGo = all.filter((one) => {
    // The Learner may have added a dropped one themselves since, or have removed it.
    if (one.gone === "dropped") return !others.some((other) => isSame(one, other));
    return one.addedBy === "app" && !one.gone;
  });
  // One of the Learner's that had to go when its Concept came back is the first to return.
  const inOrder = mayGo.toSorted((a, b) => Number(b.addedBy === "learner") - Number(a.addedBy === "learner"));
  const removed = others.filter(({ gone }) => gone === "removed");
  const dropped = unfit(inOrder, ofLearner, removed);
  for (const one of mayGo) {
    const gone = dropped.includes(one) ? "dropped" : undefined;
    if (gone !== one.gone) await ctx.db.patch(one._id, { gone });
  }
  const staying = [...ofLearner, ...removed, ...mayGo.filter((one) => !dropped.includes(one))];
  return dropped
    .filter(({ _id, gone }) => !gone || expected.includes(_id))
    .filter((one, i, all) => ![...staying, ...all.slice(0, i)].some((other) => isSame(other, one)))
    .map(({ _id, concept, prerequisite }) => ({ link: _id, concept, prerequisite }));
}
