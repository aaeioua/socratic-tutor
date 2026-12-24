import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { ask, ModelError, type ModelMessage, type Problem } from "./model";
import { problem } from "./schema";

const SAVE_EVERY_MS = 50;
const MAX_MESSAGES = 1000;

// A stand-in until the tutoring policy brings the real prompt.
const SYSTEM = `You are a Socratic tutor. Help the Learner work things out by asking before telling, with one question at a time. Keep replies under about 150 words. Write in Markdown, with maths as LaTeX between $ signs, or between $$ signs on lines of their own, and code in fenced blocks.`;

/** Writes one reply, from the Learner's message to its last word. */
export const write = internalAction({
  args: { reply: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, { reply }) => {
    const messages: ModelMessage[] = await ctx.runQuery(internal.reply.threadSoFar, { reply });

    let text = "";
    const ending = ask({ job: "tutoring", system: SYSTEM, messages }, (soFar) => {
      text = soFar;
    }).catch((error: unknown) => ({ problem: problemFrom(error) }));

    let saved = "";
    for (;;) {
      const end = await Promise.race([ending, sleep(SAVE_EVERY_MS)]);
      if (end) {
        await ctx.runMutation(internal.reply.finish, { reply, text, end });
        return null;
      }
      if (text === saved) continue;
      saved = text;
      await ctx.runMutation(internal.reply.save, { reply, text });
    }
  },
});

/** What the model is given: everything before the reply that got an answer. */
export const threadSoFar = internalQuery({
  args: { reply: v.id("messages") },
  handler: async (ctx, args): Promise<ModelMessage[]> => {
    const reply = (await ctx.db.get(args.reply))!;
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", reply.n))
      .order("desc")
      .take(MAX_MESSAGES);
    return messages
      .filter(({ status }) => status !== "waiting")
      .toReversed()
      .map(({ role, sent }) => ({ role, text: sent }));
  },
});

export const save = internalMutation({
  args: { reply: v.id("messages"), text: v.string() },
  returns: v.null(),
  handler: async (ctx, { reply, text }) => {
    await ctx.db.patch(reply, { shown: text, sent: text });
    return null;
  },
});

/** Ends the reply. One that didn't reach its end keeps the text it has. */
export const finish = internalMutation({
  args: {
    reply: v.id("messages"),
    text: v.string(),
    end: v.union(v.object({ model: v.string() }), v.object({ problem })),
  },
  returns: v.null(),
  handler: async (ctx, { reply, text, end }) => {
    const written = { shown: text, sent: text };
    if (text.trim() === "") {
      const why = "problem" in end ? end.problem : { message: "The tutor's reply was empty." };
      await leaveWaiting(ctx, reply, why);
    } else if ("problem" in end) {
      await ctx.db.patch(reply, { ...written, status: "cut_off", problem: end.problem });
    } else {
      await ctx.db.patch(reply, { ...written, status: "complete", model: end.model });
    }
    return null;
  },
});

/** Takes the empty reply away and puts the reason on the message it was for. */
async function leaveWaiting(ctx: MutationCtx, id: Id<"messages">, why: Problem) {
  const reply = (await ctx.db.get(id))!;
  const message = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", reply.n))
    .order("desc")
    .first();
  await ctx.db.delete(id);
  await ctx.db.patch(message!._id, { status: "waiting", problem: why });
}

function problemFrom(error: unknown): Problem {
  if (error instanceof ModelError) return error.problem;
  console.error("Writing a reply failed:", error);
  return { message: "Something went wrong in the app." };
}

function sleep(ms: number) {
  return new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms));
}
