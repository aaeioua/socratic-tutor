import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { resultFrom, resultShown } from "./learnerModel";
import { requireOwner, requireThread } from "./owner";
import { isUnfinished, startReply, stopReply } from "./reply";
import { turnWithRoom } from "./restart";
import schema from "./schema";
import { beginTurn } from "./turn";
import type { Said } from "./turn";

const MAX_LENGTH = 20_000;

const { role, shown, lead, model, status, problem, citations, flagged } = schema.tables.messages.validator.fields;

/** Adds the Learner's message to a Thread. The reply writes itself from there. */
export const send = mutation({
  args: { thread: v.id("threads"), text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const text = checkedText(args.text);
    await sendMessage(ctx, await requireThread(ctx, owner, args.thread), { text });
    await ctx.db.patch(args.thread, { usedAt: Date.now() });
    return null;
  },
});

/** Ends the reply that is being written. What it says so far stays. */
export const stop = mutation({
  args: { thread: v.id("threads") },
  returns: v.null(),
  handler: async (ctx, { thread }) => {
    const owner = await requireOwner(ctx);
    await requireThread(ctx, owner, thread);
    const last = await lastMessage(ctx, thread);
    // It may have finished just before the Learner pressed.
    if (last && isUnfinished(last)) await stopReply(ctx, last);
    return null;
  },
});

/** Sends a message that got no reply, as it now reads, at the end of its Thread. */
export const sendAgain = mutation({
  args: { message: v.id("messages"), text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id, status, ...message } = await requireMessage(ctx, owner, args.message);
    const text = checkedText(args.text);
    if (status !== "waiting") {
      throw new ConvexError({
        code: "NOT_WAITING",
        message: "This message has already been sent again.",
      });
    }
    const n = await nextPlace(ctx, message.thread);
    // In other words it may be something else, such as an answer.
    const disputes = text === message.shown ? message.disputes : undefined;
    const thread = await beginTurn(ctx, await requireThread(ctx, owner, message.thread), { text, disputes });
    // What it is sent with is made anew, because the Thread may have gone on since.
    const turn = await turnWithRoom(ctx, thread, { text, disputes });
    await ctx.db.patch(_id, { n, shown: text, disputes, ...turn, status: "complete", problem: undefined });
    await addReply(ctx, thread, n + 1);
    await ctx.db.patch(thread._id, { usedAt: Date.now() });
    return null;
  },
});

/** Has the last reply written again from its start, if it was cut off for good. */
export const writeAgain = mutation({
  args: { reply: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const reply = await requireMessage(ctx, owner, args.reply);
    const last = await lastMessage(ctx, reply.thread);
    if (last?._id !== reply._id || reply.status !== "cut_off" || isUnfinished(reply)) {
      throw new ConvexError({
        code: "NOT_CUT_OFF",
        message: "This reply can't be written again.",
      });
    }
    await startReply(ctx, reply._id);
    await ctx.db.patch(reply.thread, { usedAt: Date.now() });
    return null;
  },
});

/** A Thread's messages, newest first, so that a long one is read from its end. */
export const list = query({
  args: { thread: v.id("threads"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      _id: v.id("messages"),
      role,
      shown,
      // Who led when the Learner sent it. Not on the tutor's.
      lead,
      model,
      status,
      problem,
      // It was cut off, and a new one takes its place by itself.
      startsAgain: v.optional(v.literal(true)),
      // The tutor is looking something up, or reading what it found.
      isLookingUp: v.optional(v.literal(true)),
      citations,
      // What the Learner reported about it.
      flagged,
      // What the log got from the answer that this replies to.
      result: v.optional(resultShown),
    }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    await requireThread(ctx, owner, args.thread);
    const result = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread", args.thread))
      .order("desc")
      .paginate(args.paginationOpts);
    return { ...result, page: await Promise.all(result.page.map((message) => asShown(ctx, message))) };
  },
});

async function asShown(ctx: QueryCtx, { writing, lookups, ...message }: Doc<"messages">) {
  const { _id, role, shown, lead, model, status, problem, flagged } = message;
  const citations = message.citations?.length ? message.citations : undefined;
  const startsAgain = status === "cut_off" && writing ? (true as const) : undefined;
  const isLookingUp = status === "writing" && lookups && shown === "" ? (true as const) : undefined;
  const result = await resultFrom(ctx, message);
  return { _id, role, shown, lead, model, status, problem, startsAgain, isLookingUp, citations, flagged, result };
}

/** Returns what the Learner wrote without the space around it, or refuses it. */
export function checkedText(text: string) {
  const clean = text.trim();
  if (clean === "") {
    throw new ConvexError({ code: "MESSAGE_EMPTY", message: "Write a message first." });
  }
  if (clean.length > MAX_LENGTH) {
    throw new ConvexError({
      code: "MESSAGE_TOO_LONG",
      message: `Use ${MAX_LENGTH.toLocaleString("en")} characters or fewer.`,
    });
  }
  return clean;
}

/** Saves the message and has a reply written to it. */
export async function sendMessage(ctx: MutationCtx, before: Doc<"threads">, said: Said) {
  const n = await nextPlace(ctx, before._id);
  const thread = await beginTurn(ctx, before, said);
  await ctx.db.insert("messages", {
    owner: thread.owner,
    thread: thread._id,
    n,
    role: "learner",
    shown: said.text,
    disputes: said.disputes,
    ...(await turnWithRoom(ctx, thread, said)),
    status: "complete",
  });
  await addReply(ctx, thread, n + 1);
}

async function addReply(ctx: MutationCtx, { _id: thread, owner }: Doc<"threads">, n: number) {
  const empty = { role: "tutor", shown: "", sent: "", status: "writing" } as const;
  await startReply(ctx, await ctx.db.insert("messages", { owner, thread, n, ...empty }));
}

/** The place after a Thread's last message, or a refusal if that isn't finished. */
async function nextPlace(ctx: QueryCtx, thread: Id<"threads">) {
  const last = await lastMessage(ctx, thread);
  if (last && isUnfinished(last)) {
    throw new ConvexError({
      code: "STILL_WRITING",
      message: "Wait until the tutor has finished its reply.",
    });
  }
  return (last?.n ?? 0) + 1;
}

function lastMessage(ctx: QueryCtx, thread: Id<"threads">) {
  return ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread))
    .order("desc")
    .first();
}

export async function requireMessage(ctx: QueryCtx, owner: string, id: Id<"messages">) {
  const message = await ctx.db.get(id);
  if (message?.owner !== owner) {
    throw new ConvexError({ code: "NO_MESSAGE", message: "This message doesn't exist." });
  }
  await requireThread(ctx, owner, message.thread);
  return message;
}
