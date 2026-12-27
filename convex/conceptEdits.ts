/**
 * The Learner's edits of a Concept. Each is saved with an entry in the log, by which the
 * Concept's record is worked out again and the edit can be undone. The rules are in edits.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { changed, takingBack } from "./edits";
import type { Change } from "./edits";
import { addToLog, lastEditIn, logOn } from "./learnerModel";
import { requireConcept, requireOwner } from "./owner";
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
    await save(ctx, concept, { type: "undo", edit: last._id, change: takingBack(last.change) });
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
