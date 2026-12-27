/**
 * The Learner's edits of a Concept. Each is saved with an entry in the log, by which the
 * Concept's record is worked out again and the edit can be undone. The rules are in edits.ts,
 * and those for what it needs in loops.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { bridge } from "./bridges";
import { sure } from "./checks";
import { allLinksOf, betweenConcepts, linksBetweenShown, linksOf } from "./concepts";
import { isTaught } from "./bookList";
import { changed, movedBy, takingBack } from "./edits";
import type { Change, Dropped, Pairs } from "./edits";
import { addToLog, lastEditIn, ownLog, saveStanding } from "./learnerModel";
import { isSame, loopIn, unfit } from "./loops";
import type { Link } from "./loops";
import { lastMessage } from "./messages";
import { requireConcept, requireConceptOrDeleted, requireOwner } from "./owner";
import { checkedName } from "./projects";
import { isUnfinished } from "./reply";
import schema from "./schema";
import { saveApart } from "./turn";

const MAX_PART_LENGTH = 300;
const MAX_THREADS = 2000;

const concept = v.id("concepts");
const { id: part } = schema.tables.concepts.validator.fields.parts.element.fields;
const { pairs } = schema.tables.concepts.validator.fields.merged.fields;
/** A Concept, one to merge into it, and which Parts of that are taken for the same as one of its own. */
export const toMerge = { concept, other: concept, pairs };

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
    await refuseMergeLoops(ctx, concept.project);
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
      if (change.does === "link") await ctx.db.delete(change.link);
      else await restoreLink(ctx, concept.project, change);
    }
    if (change.does === "merge") await takeApart(ctx, concept, last);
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
  await ctx.db.patch(concept._id, { quotes: without(concept.quotes, other.quotes) });

  const moved = new Set(movedBy(change).map(({ id }) => id));
  const log = await ownLog(ctx, concept._id);
  for (const { _id: said, at, entry } of log.slice(log.findIndex((one) => one._id === _id))) {
    if (entry.type !== "correction") continue;
    const parts = entry.parts.filter((id) => moved.has(id));
    if (parts.length === 0) continue;
    const copy = { ...entry, parts, copyOf: entry.copyOf ?? said };
    await ctx.db.insert("log", { owner: other.owner, project: other.project, concept: other._id, at, entry: copy });
  }
  await saveStanding(ctx, { ...other, merged: undefined });
}

/** Has each open question go to the Concept that has its Part, now that a merge is undone. */
async function takeThreadsApart(ctx: MutationCtx, concept: Doc<"concepts">) {
  const threads = await ctx.db
    .query("threads")
    .withIndex("by_project", (q) => q.eq("project", concept.project))
    .order("desc")
    .take(MAX_THREADS);
  for (const thread of threads) {
    if (thread.concept === concept._id || thread.before?.concept === concept._id || thread.review) {
      const last = await lastMessage(ctx, thread._id);
      // A reply that is being written goes by the merged Concept, so its Thread follows when that ends.
      if (!last || !isUnfinished(last)) await saveApart(ctx, thread);
    }
  }
}

/** The first list without what is in the second, each as often as it is there. */
function without<One>(all: One[], some: One[]) {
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

/** Refuses a merge by which the Learner's own links close a loop. */
async function refuseMergeLoops(ctx: QueryCtx, project: Id<"projects">) {
  const ofLearner = betweenConcepts(await linksOf(ctx, project)).filter(({ addedBy }) => addedBy === "learner");
  for (const [i, link] of ofLearner.entries()) {
    const loop = loopIn(ofLearner.slice(0, i), link);
    if (loop) throw await loopRefusal(ctx, loop, "Not merged");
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

/** Puts a link that the Learner removed back on the map. */
async function restoreLink(ctx: MutationCtx, project: Id<"projects">, { link: id, also = [] }: Extract<Change, { does: "unlink" }>) {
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
async function settle(ctx: MutationCtx, project: Id<"projects">, expected: Id<"links">[] = []): Promise<Dropped> {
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
