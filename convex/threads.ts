import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { sure } from "./checks";
import { partShown, partsShown, resultsOn, standingOn } from "./learnerModel";
import { checkedText, sendMessage } from "./messages";
import { requireOwner, requireProject, requireThread } from "./owner";
import schema from "./schema";

const MAX_TITLE_LENGTH = 60;
const MAX_LISTED = 1000;

const { lead } = schema.tables.threads.validator.fields;
const { name } = schema.tables.concepts.validator.fields;

/** Begins a Thread with the Learner's first message and returns its ID. */
export const start = mutation({
  args: { project: v.id("projects"), text: v.string() },
  returns: v.id("threads"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const text = checkedText(args.text);
    await requireProject(ctx, owner, args.project);
    const thread = await ctx.db.insert("threads", {
      owner,
      project: args.project,
      title: titleFrom(text),
      lead: "learner",
      usedAt: Date.now(),
    });
    await sendMessage(ctx, sure(await ctx.db.get(thread)), text);
    return thread;
  },
});

/** A Project's Threads, the last one the Learner wrote in first. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(v.object({ _id: v.id("threads"), title: v.string() })),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, args.project);
    const threads = await ctx.db
      .query("threads")
      .withIndex("by_project", (q) => q.eq("project", args.project))
      .order("desc")
      .take(MAX_LISTED);
    return threads.map(({ _id, title }) => ({ _id, title }));
  },
});

/** Who leads in a Thread, whether a question of the tutor's is open, and the Concept being taught. */
export const get = query({
  args: { thread: v.id("threads") },
  returns: v.object({
    lead,
    isAsking: v.boolean(),
    concept: v.optional(v.object({ _id: v.id("concepts"), name, parts: v.array(partShown) })),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { lead, openQuestion, concept: id } = await requireThread(ctx, owner, args.thread);
    const concept = id && (await ctx.db.get(id));
    return {
      lead,
      isAsking: openQuestion !== undefined,
      concept: concept
        ? {
            _id: concept._id,
            name: concept.name,
            parts: partsShown(concept, standingOn(concept, await resultsOn(ctx, concept))),
          }
        : undefined,
    };
  },
});

/** Changes who leads, from the Learner's next message on. */
export const setLead = mutation({
  args: { thread: v.id("threads"), lead },
  returns: v.null(),
  handler: async (ctx, { thread, lead }) => {
    const owner = await requireOwner(ctx);
    await requireThread(ctx, owner, thread);
    await ctx.db.patch(thread, { lead });
    return null;
  },
});

/** The first line of the message, cut at a word if it is long. */
function titleFrom(text: string) {
  const line = sure(text.split("\n", 1)[0]);
  if (line.length <= MAX_TITLE_LENGTH) return line;
  return `${line.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, "")}…`;
}
