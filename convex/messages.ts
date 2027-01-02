import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { isFromPhoto, resultFrom, resultOf, resultShown } from "./learnerModel";
import { messageFor } from "./history";
import { offerOf, offerShown } from "./missing";
import { asItIsHere } from "./model";
import { requireOwner, requireThread } from "./owner";
import { isUnfinished, startReply, stopReply } from "./reply";
import { turnWithRoom } from "./restart";
import { photoUrls, takePhotos } from "./photos";
import schema from "./schema";
import { beginTurn, goBack, withdrawMisread } from "./turn";
import type { Said } from "./turn";

const MAX_LENGTH = 20_000;

const { role, shown, lead, model, status, problem, citations, flagged, beginsReview } = schema.tables.messages.validator.fields;

/** Adds the Learner's message to a Thread. The reply writes itself from there. */
export const send = mutation({
  args: { thread: v.id("threads"), text: v.string(), photos: v.optional(v.array(v.id("unsentPhotos"))) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const text = checkedText(args.text);
    const thread = await requireThread(ctx, owner, args.thread);
    await sendMessage(ctx, thread, { text, photos: await takePhotos(ctx, owner, args.photos) });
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
    await sendKept(ctx, await requireOwner(ctx), args);
    return null;
  },
});

/** Sends a message that got no reply, as it now reads, or refuses if it doesn't wait any more. */
export async function sendKept(ctx: MutationCtx, owner: string, args: { message: Id<"messages">; text: string }) {
  const message = await requireMessage(ctx, owner, args.message);
  const text = message.beginsReview ? "" : checkedText(args.text);
  if (message.status !== "waiting") {
    throw new ConvexError({
      code: "NOT_WAITING",
      message: "This message has already been sent again.",
    });
  }
  await sendWaiting(ctx, await requireThread(ctx, owner, message.thread), message, text);
}

/**
 * Has the Learner's last message read like this instead, and a new reply take the place
 * of the one it got. What came of the old version is taken back first, as `goBack` says.
 */
export const edit = mutation({
  args: { message: v.id("messages"), text: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const message = await requireMessage(ctx, owner, args.message);
    const text = checkedText(args.text);
    const thread = await requireThread(ctx, owner, message.thread);
    requireFinished(await lastMessage(ctx, thread._id));
    const last = await lastExchange(ctx, thread);
    if (last?.message._id !== message._id) {
      throw new ConvexError({ code: "CANT_EDIT", message: "This message can't be edited any more." });
    }
    const before = await goBack(ctx, thread, last.reply);
    // Without its reply it is one that waits, so the model gets nothing of the old version.
    await ctx.db.patch(message._id, { status: "waiting" });
    await sendWaiting(ctx, before, message, text);
    // What they chose since is for the message after this one.
    if (thread.chosen) await ctx.db.patch(thread._id, { chosen: thread.chosen });
    return null;
  },
});

/** Withdraws the result that this reply gave, because the photo with the answer was misread. The tutor isn't asked. */
export const photoWasMisread = mutation({
  args: { reply: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const reply = await requireMessage(ctx, owner, args.reply);
    const result = await resultOf(ctx, reply._id);
    if (!result || !(await isFromPhoto(ctx, result.answerFrom))) {
      throw new ConvexError({ code: "NO_PHOTO_RESULT", message: "There is no result here that came from a photo." });
    }
    if (result.withdrawn) {
      throw new ConvexError({ code: "WITHDRAWN", message: "This result has already been withdrawn." });
    }
    await withdrawMisread(ctx, await requireThread(ctx, owner, reply.thread), result);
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
      // Where its photos are.
      photos: v.optional(v.array(v.string())),
      // Who led when the Learner sent it. Not on the tutor's.
      lead,
      model,
      status,
      problem,
      // It was cut off, and a new one takes its place by itself.
      startsAgain: v.optional(v.literal(true)),
      // Why nothing of it has come yet, while it is asked for again.
      waitsFor: problem,
      // The tutor is looking something up, or reading what it found.
      isLookingUp: v.optional(v.literal(true)),
      // It has no text: the app sent it to have the tutor begin a Review, and it got no reply.
      beginsReview,
      citations,
      // It is a reply to that message, not to anything that the Learner wrote.
      judgesNothing: v.optional(v.literal(true)),
      // What the Learner reported about it.
      flagged,
      // It is the Learner's last message, and they can edit it.
      canEdit: v.optional(v.literal(true)),
      // What the log got from the answer that this replies to.
      result: v.optional(resultShown),
      // What the app offers to do about something that isn't on the map, or what came of that.
      offer: v.optional(offerShown),
    }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const thread = await requireThread(ctx, owner, args.thread);
    const last = await lastExchange(ctx, thread);
    const latest = await lastMessage(ctx, args.thread);
    const result = await ctx.db
      .query("messages")
      .withIndex("by_thread", (q) => q.eq("thread", args.thread))
      .order("desc")
      .paginate(args.paginationOpts);
    const asListed = async (message: Doc<"messages">) => ({
      ...(await asShown(ctx, message)),
      judgesNothing:
        thread.review && message.role === "tutor" && (await messageFor(ctx, message)).beginsReview ? (true as const) : undefined,
      canEdit: message._id === last?.message._id ? (true as const) : undefined,
    });
    // Nothing is left to do about one that got its reply, or once the Learner has written since.
    const page = result.page.filter(({ _id, beginsReview, status }) => !beginsReview || (status === "waiting" && _id === latest?._id));
    return { ...result, page: await Promise.all(page.map(asListed)) };
  },
});

async function asShown(ctx: QueryCtx, { writing, lookups, ...message }: Doc<"messages">) {
  const { _id, role, shown, lead, model, status, problem, flagged, beginsReview } = message;
  const citations = message.citations?.length ? message.citations : undefined;
  const startsAgain = status === "cut_off" && writing ? (true as const) : undefined;
  const isLookingUp = status === "writing" && lookups && shown === "" ? (true as const) : undefined;
  const waitsFor = status === "writing" ? writing?.waitsFor : undefined;
  const result = await resultFrom(ctx, message);
  const photos = await photoUrls(ctx, message);
  const offer = await offerOf(ctx, message);
  return { _id, role, shown, photos, lead, model, status, problem: asItIsHere(problem), startsAgain, waitsFor, isLookingUp, beginsReview, citations, flagged, result, offer };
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

/** Saves the message with its photos and has a reply written to it. */
export async function sendMessage(ctx: MutationCtx, before: Doc<"threads">, said: Said) {
  const n = await nextPlace(ctx, before._id);
  const thread = await beginTurn(ctx, before, said);
  await ctx.db.insert("messages", {
    owner: thread.owner,
    thread: thread._id,
    n,
    role: "learner",
    shown: said.text,
    photos: said.photos,
    disputes: said.disputes,
    beginsReview: said.beginsReview,
    ...(await turnWithRoom(ctx, thread, said)),
    status: "complete",
  });
  await addReply(ctx, thread, n + 1);
}

/** Sends a message that waits, as it now reads, at the end of its Thread. */
async function sendWaiting(ctx: MutationCtx, before: Doc<"threads">, { _id, shown, ...message }: Doc<"messages">, text: string) {
  const n = await nextPlace(ctx, before._id);
  // In other words it may be something else, such as an answer.
  const disputes = text === shown ? message.disputes : undefined;
  const thread = await beginTurn(ctx, before, { text, disputes });
  // What it is sent with is made anew, because the Thread may have gone on since.
  const turn = await turnWithRoom(ctx, thread, { text, photos: message.photos, disputes, beginsReview: message.beginsReview }, message.lookupSize);
  await ctx.db.patch(_id, { n, shown: text, disputes, ...turn, sentAt: Date.now(), status: "complete", problem: undefined, lookupSize: undefined });
  await addReply(ctx, thread, n + 1);
  await ctx.db.patch(thread._id, { usedAt: Date.now() });
}

async function addReply(ctx: MutationCtx, { _id: thread, owner }: Doc<"threads">, n: number) {
  const empty = { role: "tutor", shown: "", sent: "", status: "writing" } as const;
  await startReply(ctx, await ctx.db.insert("messages", { owner, thread, n, ...empty }));
}

/** The place after a Thread's last message, or a refusal if that isn't finished. */
async function nextPlace(ctx: QueryCtx, thread: Id<"threads">) {
  const last = await lastMessage(ctx, thread);
  requireFinished(last);
  return (last?.n ?? 0) + 1;
}

function requireFinished(last: Doc<"messages"> | null) {
  if (last && isUnfinished(last)) {
    throw new ConvexError({
      code: "STILL_WRITING",
      message: "Wait until the tutor has finished its reply.",
    });
  }
}

export function lastMessage(ctx: QueryCtx, thread: Id<"threads">) {
  return ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread))
    .order("desc")
    .first();
}

/**
 * The Learner's last message and the reply to it, if they can edit it. They can't while
 * that is being written, or if a button sent the message to dispute an earlier reply or begin a Review.
 */
async function lastExchange(ctx: QueryCtx, thread: Doc<"threads">) {
  const reply = await lastMessage(ctx, thread._id);
  if (!thread.before || reply?.role !== "tutor" || isUnfinished(reply)) return undefined;
  const message = await messageFor(ctx, reply);
  return message.disputes || message.beginsReview ? undefined : { message, reply };
}

export async function requireMessage(ctx: QueryCtx, owner: string, id: Id<"messages">) {
  const message = await ctx.db.get(id);
  if (message?.owner !== owner) {
    throw new ConvexError({ code: "NO_MESSAGE", message: "This message doesn't exist." });
  }
  await requireThread(ctx, owner, message.thread);
  return message;
}
