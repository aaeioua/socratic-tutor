import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type MutationCtx, query, type QueryCtx } from "./_generated/server";
import { requireOwner } from "./owner";
import { isUnfinished, startReply, stopReply } from "./reply";
import schema from "./schema";

const MAX_LENGTH = 20_000;

const { role, shown, model, status, problem } = schema.tables.messages.validator.fields;

/** Adds the Learner's message to a Thread. The reply writes itself from there. */
export const send = mutation({
  args: { thread: v.id("threads"), text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const text = checkedText(args.text);
    await requireThread(ctx, owner, args.thread);
    await sendMessage(ctx, owner, args.thread, text);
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
    const { _id, thread, status } = await requireMessage(ctx, owner, args.message);
    const text = checkedText(args.text);
    if (status !== "waiting") {
      throw new ConvexError({
        code: "NOT_WAITING",
        message: "This message has already been sent again.",
      });
    }
    const n = await nextPlace(ctx, thread);
    const sent = { shown: text, sent: text, status: "complete", problem: undefined } as const;
    await ctx.db.patch(_id, { n, ...sent });
    await addReply(ctx, owner, thread, n + 1);
    await ctx.db.patch(thread, { usedAt: Date.now() });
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
      model,
      status,
      problem,
      // It was cut off, and a new one takes its place by itself.
      startsAgain: v.optional(v.literal(true)),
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
    return { ...result, page: result.page.map(asShown) };
  },
});

function asShown({ _id, role, shown, model, status, problem, writing }: Doc<"messages">) {
  const startsAgain = status === "cut_off" && writing ? (true as const) : undefined;
  return { _id, role, shown, model, status, problem, startsAgain };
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
export async function sendMessage(
  ctx: MutationCtx,
  owner: string,
  thread: Id<"threads">,
  text: string,
) {
  const n = await nextPlace(ctx, thread);
  await ctx.db.insert("messages", {
    owner,
    thread,
    n,
    role: "learner",
    shown: text,
    sent: text,
    status: "complete",
  });
  await addReply(ctx, owner, thread, n + 1);
}

async function addReply(ctx: MutationCtx, owner: string, thread: Id<"threads">, n: number) {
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

async function requireMessage(ctx: QueryCtx, owner: string, id: Id<"messages">) {
  const message = await ctx.db.get(id);
  if (message?.owner !== owner) {
    throw new ConvexError({ code: "NO_MESSAGE", message: "This message doesn't exist." });
  }
  return message;
}

async function requireThread(ctx: QueryCtx, owner: string, id: Id<"threads">) {
  const thread = await ctx.db.get(id);
  if (thread?.owner !== owner) {
    throw new ConvexError({ code: "NO_THREAD", message: "This Thread doesn't exist." });
  }
}
