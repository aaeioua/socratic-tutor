import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { checkedText, sendMessage } from "./messages";
import { requireOwner } from "./owner";

const MAX_TITLE_LENGTH = 60;
const MAX_LISTED = 1000;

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
    await sendMessage(ctx, owner, thread, text);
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

async function requireProject(ctx: QueryCtx, owner: string, id: Id<"projects">) {
  const project = await ctx.db.get(id);
  if (project?.owner !== owner) {
    throw new ConvexError({ code: "NO_PROJECT", message: "This Project doesn't exist." });
  }
}

/** The first line of the message, cut at a word if it is long. */
function titleFrom(text: string) {
  const line = text.split("\n", 1)[0]!;
  if (line.length <= MAX_TITLE_LENGTH) return line;
  return `${line.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, "")}…`;
}
