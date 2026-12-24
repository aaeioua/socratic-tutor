import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { goOnWithPages, isAlive } from "./jobs";
import { ask, BrokeOff, ModelError, type ModelMessage, type Problem } from "./model";
import { problem } from "./schema";

const SAVE_EVERY_MS = 50;
// How soon a reply without new text finds out that it was stopped.
const LOOK_EVERY_MS = 500;
const CHECK_EVERY_MS = 2000;
// Gives an app that crashed the time to come back.
const START_AGAIN_AFTER_MS = 8000;
const MAX_ATTEMPTS = 3;
const MAX_MESSAGES = 1000;

/** One try at a reply. A try that is over can't save anything any more. */
const attempt = v.object({ reply: v.id("messages"), attempt: v.number() });
type Attempt = Infer<typeof attempt>;

// A stand-in until the tutoring policy brings the real prompt.
const SYSTEM = `You are a Socratic tutor. Help the Learner work things out by asking before telling, with one question at a time. Keep replies under about 150 words. Write in Markdown, with maths as LaTeX between $ signs, or between $$ signs on lines of their own, and code in fenced blocks.`;

/**
 * Has an empty or cut-off reply written from its start. What a cut-off one says
 * stays, and it stays cut off, until the new text begins.
 */
export async function startReply(ctx: MutationCtx, reply: Id<"messages">, attempt = 1) {
  // Scheduled, so it carries on when the page closes.
  const run = await ctx.scheduler.runAfter(0, internal.reply.write, { reply, attempt });
  await ctx.db.patch(reply, { problem: undefined, writing: { attempt, run } });
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.reply.check, { reply, attempt });
}

/** Whether a reply is being written, or will be again by itself. */
export function isUnfinished({ status, writing }: Doc<"messages">) {
  return status === "writing" || writing !== undefined;
}

/** Ends an unfinished reply where it is, because the Learner wants no more of it. */
export async function stopReply(ctx: MutationCtx, reply: Doc<"messages">) {
  if (reply.shown.trim() === "") await leaveWaiting(ctx, reply);
  else await ctx.db.patch(reply._id, { status: "stopped", writing: undefined });
  await goOnWithPages(ctx);
}

/** Writes one reply, from the Learner's message to its last word. */
export const write = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const messages: ModelMessage[] | null = await ctx.runQuery(internal.reply.threadSoFar, attempt);
    if (!messages) return null;

    let text = "";
    const stop = new AbortController();
    const onText = (soFar: string) => {
      text = soFar;
    };
    const ending = ask({ job: "tutoring", system: SYSTEM, messages }, onText, stop.signal).then(
      ({ model }) => ({ model }),
      endingFrom,
    );

    let saved = "";
    let savedAt = Date.now();
    for (;;) {
      const end = await Promise.race([ending, sleep(SAVE_EVERY_MS)]);
      if (end) {
        await ctx.runMutation(internal.reply.finish, { ...attempt, text, end });
        return null;
      }
      if (text === saved && Date.now() - savedAt < LOOK_EVERY_MS) continue;
      saved = text;
      savedAt = Date.now();
      if (!(await ctx.runMutation(internal.reply.save, { ...attempt, text }))) {
        stop.abort();
        return null;
      }
    }
  },
});

/** What the model is given: everything before the reply that got an answer. */
export const threadSoFar = internalQuery({
  args: attempt,
  handler: async (ctx, args): Promise<ModelMessage[] | null> => {
    const reply = await beingWritten(ctx, args);
    if (!reply) return null;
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

/** Returns whether to go on writing. */
export const save = internalMutation({
  args: { ...attempt.fields, text: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { text, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (reply && text !== "" && (text !== reply.shown || reply.status !== "writing")) {
      await ctx.db.patch(reply._id, { shown: text, sent: text, status: "writing" });
    }
    return reply !== null;
  },
});

const ending = v.union(
  v.object({ model: v.string() }),
  v.object({ problem }),
  v.object({ brokeOff: v.literal(true) }),
);

export const finish = internalMutation({
  args: { ...attempt.fields, text: v.string(), end: ending },
  returns: v.null(),
  handler: async (ctx, { text, end, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    if ("brokeOff" in end) await cutOff(ctx, reply, text);
    else if ("problem" in end) await giveUp(ctx, reply, text, end.problem);
    else if (text.trim() === "") {
      await giveUp(ctx, reply, text, { message: "The tutor's reply was empty." });
    } else {
      await ctx.db.patch(reply._id, {
        shown: text,
        sent: text,
        status: "complete",
        model: end.model,
        writing: undefined,
      });
      await goOnWithPages(ctx);
    }
    return null;
  },
});

/**
 * Looks in on a reply until it ends, because Convex doesn't repeat an action
 * that a restart cuts short. It does keep this appointment through a restart.
 */
export const check = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    if (await isAlive(ctx, reply.writing!.run)) {
      await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.reply.check, attempt);
    } else {
      await cutOff(ctx, reply, reply.shown);
    }
    return null;
  },
});

export const startAgain = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    // Unless the Learner has stopped it meanwhile.
    if (await beingWritten(ctx, attempt)) await startReply(ctx, attempt.reply, attempt.attempt);
    return null;
  },
});

/** The reply, or null if this try at it is over. */
async function beingWritten(ctx: QueryCtx, { reply: id, attempt }: Attempt) {
  const reply = await ctx.db.get(id);
  return reply?.writing?.attempt === attempt ? reply : null;
}

/** Keeps the text of a reply that a crash ended until a new one takes its place. */
async function cutOff(ctx: MutationCtx, reply: Doc<"messages">, text: string) {
  const attempt = reply.writing!.attempt + 1;
  if (attempt > MAX_ATTEMPTS) {
    await giveUp(ctx, reply, text, { message: `The reply broke off ${MAX_ATTEMPTS} times.` });
    return;
  }
  const next = { reply: reply._id, attempt };
  const run = await ctx.scheduler.runAfter(START_AGAIN_AFTER_MS, internal.reply.startAgain, next);
  const kept = text || reply.shown;
  await ctx.db.patch(reply._id, {
    shown: kept,
    sent: kept,
    status: "cut_off",
    writing: { attempt, run },
  });
}

/** Ends a reply that didn't reach its end. It keeps the last text it had. */
async function giveUp(ctx: MutationCtx, reply: Doc<"messages">, text: string, problem: Problem) {
  const kept = text.trim() === "" ? reply.shown : text;
  if (kept.trim() === "") {
    await leaveWaiting(ctx, reply, problem);
  } else {
    const end = { status: "cut_off" as const, problem, writing: undefined };
    await ctx.db.patch(reply._id, { shown: kept, sent: kept, ...end });
  }
  await goOnWithPages(ctx);
}

/** Takes the empty reply away, and puts the reason on the message it was for. */
async function leaveWaiting(ctx: MutationCtx, reply: Doc<"messages">, problem?: Problem) {
  const message = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", reply.n))
    .order("desc")
    .first();
  await ctx.db.delete(reply._id);
  await ctx.db.patch(message!._id, { status: "waiting", problem });
}

function endingFrom(error: unknown): Infer<typeof ending> {
  if (error instanceof BrokeOff) return { brokeOff: true };
  if (error instanceof ModelError) return { problem: error.problem };
  console.error("Writing a reply failed:", error);
  return { problem: { message: "Something went wrong in the app." } };
}

function sleep(ms: number) {
  return new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms));
}
