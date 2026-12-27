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
import { betweenConcepts, linksBetweenShown, linksOf } from "./concepts";
import { changed, takingBack } from "./edits";
import type { Change, Dropped } from "./edits";
import { addToLog, lastEditIn, logOn } from "./learnerModel";
import { isSame, loopIn, unfit } from "./loops";
import type { Link } from "./loops";
import { requireConcept, requireConceptOrDeleted, requireOwner } from "./owner";
import { checkedName } from "./projects";
import schema from "./schema";

const MAX_PART_LENGTH = 300;

const concept = v.id("concepts");
const { id: part } = schema.tables.concepts.validator.fields.parts.element.fields;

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
    const link = (await linksOf(ctx, concept.project)).find(({ concept: id, prerequisite }) => {
      if (id !== concept._id) return false;
      if ("concept" in prerequisite) return "concept" in needed && prerequisite.concept === needed.concept;
      return "idea" in needed && prerequisite.idea === needed.idea && prerequisite.section === needed.section;
    });
    if (!link) throw new ConvexError({ code: "NO_LINK", message: "This has been removed." });
    await ctx.db.patch(link._id, { gone: "removed" });
    const dropped = await settle(ctx, concept.project);
    await edit(ctx, concept, { does: "unlink", link: link._id, prerequisite: link.prerequisite, dropped });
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

/** Has a deleted Concept back as it was, but for links that would close a loop by now. */
export const bringBack = mutation({
  args: { concept },
  returns: v.null(),
  handler: async (ctx, args) => {
    const concept = await requireConceptOrDeleted(ctx, await requireOwner(ctx), args.concept);
    // It is back already, for example from another tab.
    if (!concept.deleted) return null;
    // A deleted Concept can't be edited, so this is what deleted it.
    const last = sure(lastEditIn(await logOn(ctx, concept)));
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
    const last = lastEditIn(await logOn(ctx, concept));
    if (last?._id !== args.edit) {
      throw new ConvexError({ code: "NOT_LATEST", message: "This isn't the latest edit any more." });
    }
    const { change } = last;
    let dropped: Dropped = [];
    if (change.does === "link" || change.does === "unlink") {
      if (change.does === "link") await ctx.db.delete(change.link);
      else await restoreLink(ctx, concept.project, change.link);
      dropped = await settle(ctx, concept.project, change.dropped.map(({ link }) => link));
    }
    await save(ctx, concept, { type: "undo", edit: last._id, change: takingBack(last.change, dropped) });
    return null;
  },
});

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
  if (!loop) return;
  const [first, second, ...others] = await Promise.all(loop.map(async (id) => `“${sure(await ctx.db.get(id)).name}”`));
  const circle = [`${first} needs ${second}`, ...others.map((name) => `which needs ${name}`)].join(", ");
  throw new ConvexError({
    code: "LOOP",
    message: `Not saved, because your own links would go round in a circle: ${circle}. Remove one of them first.`,
  });
}

/** Puts a link that the Learner removed back on the map. */
async function restoreLink(ctx: MutationCtx, project: Id<"projects">, id: Id<"links">) {
  const link = await ctx.db.get(id);
  // It was an idea, and its Chapter turned out to have no Concept for it.
  if (!link) return;
  const [added] = betweenConcepts([link]);
  // Two ideas can have turned out to be the same Concept.
  if (added && betweenConcepts(await linksOf(ctx, project)).some((one) => isSame(one, added))) return;
  if (added?.addedBy === "learner") await refuseLoop(ctx, project, added);
  await ctx.db.patch(id, { gone: undefined });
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
 * the newest in each, and has those back that no longer do, also the Learner's from `dropClosing`.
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
  const dropped = unfit(inOrder, ofLearner);
  for (const one of mayGo) {
    const gone = dropped.includes(one) ? "dropped" : undefined;
    if (gone !== one.gone) await ctx.db.patch(one._id, { gone });
  }
  return dropped
    .filter(({ _id, gone }) => !gone || expected.includes(_id))
    .map(({ _id, concept, prerequisite }) => ({ link: _id, concept, prerequisite }));
}
