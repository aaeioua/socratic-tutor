import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { goOnWithPages, isAlive } from "./jobs";
import { ask, askForWhole, BrokeOff, ModelError, type ModelMessage, type Problem } from "./model";
import { askedIn, judgeLine, judgementIn, visibleIn } from "./replyFormat";
import schema, { problem } from "./schema";
import { judgementOf, judgeRequestFor, recordTurn } from "./turn";
import { JUDGE_SYSTEM, SYSTEM } from "./tutorPrompt";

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

/**
 * Ends an unfinished reply where it is, because the Learner wants no more of it.
 * If it had judged their message, that counts.
 */
export async function stopReply(ctx: MutationCtx, reply: Doc<"messages">) {
  const { shown, sent, status, writing } = reply;
  const judges = judgementIn(sent) !== undefined;
  if (shown.trim() === "" && !judges) {
    await leaveWaiting(ctx, reply);
  } else {
    // Nothing in a cut-off reply counts, until the one that replaces it has judged the message.
    const counts = judges || status !== "cut_off";
    const message = await messageFor(ctx, reply);
    const judgement = counts ? judgementOf(message, sent) : undefined;
    const judged = judgement && { ...judgement, model: writing?.model ?? "unknown" };
    if (counts) await recordTurn(ctx, message, { reply, judged, stopped: true });
    // Without the question that it may have been about to ask, because that isn't open.
    const kept = judged ? `${judgeLine(judged)}\n${shown}` : shown;
    await ctx.db.patch(reply._id, { sent: kept, judged, status: "stopped", writing: undefined });
  }
  await goOnWithPages(ctx);
}

/**
 * Writes one reply, from the Learner's message to its last word. It takes one
 * request, and a second one only if the first forgets to judge the message.
 */
export const write = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const messages: ModelMessage[] | null = await ctx.runQuery(internal.reply.threadSoFar, attempt);
    if (!messages) return null;

    let text = "";
    let model: string | undefined;
    const stop = new AbortController();
    const onText = (soFar: string, from?: string) => {
      text = soFar;
      model = from;
    };
    const ending = ask({ job: "tutoring", system: SYSTEM, messages }, onText, stop.signal)
      .then(async ({ model }) => {
        if (visibleIn(text).trim() === "" || judgementIn(text)) return { model };
        return { model, judged: await judgeApart(ctx, attempt, stop.signal) };
      })
      .catch(endingFrom);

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
      if (!(await ctx.runMutation(internal.reply.save, { ...attempt, text, model }))) {
        stop.abort();
        return null;
      }
    }
  },
});

/** Has a message judged by a request of its own, because the reply doesn't say how it was. */
async function judgeApart(ctx: ActionCtx, attempt: Attempt, signal: AbortSignal) {
  const text: string | null = await ctx.runQuery(internal.reply.judgeRequest, attempt);
  if (text === null) return undefined;
  const answer = await askForWhole("judging", { system: JUDGE_SYSTEM, text }, signal);
  // Without an answer, the reply stands and the message counts for nothing.
  const judgement = "reply" in answer ? judgementIn(answer.reply) : undefined;
  return judgement && "model" in answer ? { ...judgement, model: answer.model } : undefined;
}

export const judgeRequest = internalQuery({
  args: attempt,
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, attempt) => {
    const reply = await beingWritten(ctx, attempt);
    return reply && (await judgeRequestFor(ctx, await messageFor(ctx, reply), reply));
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
      .map(({ role, sent, judged }) => {
        const isWhole = role === "learner" || judgementIn(sent);
        // One reply without the line teaches the model to leave it out from then on.
        const line = judgeLine({ kind: judged?.kind ?? "other", misjudged: false });
        return { role, text: isWhole ? sent : `${line}\n${sent}` };
      });
  },
});

/** Returns whether to go on writing. */
export const save = internalMutation({
  args: { ...attempt.fields, text: v.string(), model: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { text, model, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (reply && text !== "" && (text !== reply.sent || reply.status !== "writing")) {
      const shown = visibleIn(text);
      await ctx.db.patch(reply._id, {
        sent: text,
        writing: { ...reply.writing!, model },
        // Until there is something to see, a cut-off reply stays as it is.
        ...(shown.trim() !== "" && { shown, status: "writing" }),
      });
    }
    return reply !== null;
  },
});

const ending = v.union(
  // How the message was judged is only there if the reply itself doesn't say so.
  v.object({ model: v.string(), judged: schema.tables.messages.validator.fields.judged }),
  v.object({ problem }),
  v.object({ brokeOff: v.literal(true) }),
);

export const finish = internalMutation({
  args: { ...attempt.fields, text: v.string(), end: ending },
  returns: v.null(),
  handler: async (ctx, { text, end, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    const shown = visibleIn(text);
    if ("brokeOff" in end) await cutOff(ctx, reply, shown);
    else if ("problem" in end) await giveUp(ctx, reply, shown, end.problem);
    else if (shown.trim() === "") {
      await giveUp(ctx, reply, shown, { message: "The tutor's reply was empty." });
    } else {
      const { model } = end;
      const message = await messageFor(ctx, reply);
      const judgement = judgementOf(message, text);
      const judged = judgement ? { ...judgement, model } : end.judged;
      await recordTurn(ctx, message, { reply, judged, asked: askedIn(text) });
      await ctx.db.patch(reply._id, {
        shown,
        sent: text,
        judged,
        status: "complete",
        model,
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

/** The message that a reply answers. */
async function messageFor(ctx: QueryCtx, reply: Doc<"messages">) {
  const message = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", reply.n))
    .order("desc")
    .first();
  return message!;
}

/** Keeps what the Learner saw of a reply that a crash ended until a new one takes its place. */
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
  const message = await messageFor(ctx, reply);
  await ctx.db.delete(reply._id);
  await ctx.db.patch(message._id, { status: "waiting", problem });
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
