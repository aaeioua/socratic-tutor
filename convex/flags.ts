/** What the Learner says is wrong with a reply. It is kept here, to become a checking case, and sent nowhere. */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { asSent, historyOf, lookupsOf, messageFor } from "./history";
import { requireMessage, sendMessage } from "./messages";
import { isInProject, requireOwner, requireThread } from "./owner";
import schema, { flagReason } from "./schema";
import { SYSTEM } from "./tutorPrompt";

// Of the message that was judged, in characters.
const MAX_QUOTED = 200;
const LOOKED_AT_ONCE = 100;
// Convex allows 16 MiB, and the message of each is read too.
const BYTES_AT_ONCE = 4 * 1024 * 1024;

const { reasons, model, effort, reply, turnsBefore, request } = schema.tables.flaggedReplies.validator.fields;

/** Keeps a reply with what led to it. If it judged the Learner wrongly, also asks the tutor to check again. */
export const flag = mutation({
  args: { reply: v.id("messages"), reason: flagReason },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const reply = await requireMessage(ctx, owner, args.reply);
    if (reply.role !== "tutor" || (reply.status !== "complete" && reply.status !== "stopped")) {
      throw new ConvexError({ code: "NOT_FINISHED", message: "Only a finished reply can be reported." });
    }
    const { flagged = [] } = reply;
    if (flagged.includes(args.reason)) return null;

    const message = await messageFor(ctx, reply);
    if (args.reason === "judged_wrongly" && message.beginsReview) {
      throw new ConvexError({ code: "NOTHING_JUDGED", message: "This reply hasn't judged anything that you wrote." });
    }
    const thread = await requireThread(ctx, owner, reply.thread);
    const reasons = [...flagged, args.reason];
    const record = await recordOf(ctx, reply._id);
    if (record) await ctx.db.patch(record._id, { reasons });
    else await ctx.db.insert("flaggedReplies", { owner, project: thread.project, thread: thread._id, reasons, ...(await copyOf(ctx, reply)) });
    await ctx.db.patch(reply._id, { flagged: reasons });

    if (args.reason === "judged_wrongly") {
      const { shown, disputes } = message;
      // If the tutor held its position on an earlier dispute, this one is about the same answer.
      const disputed = disputes && (await ctx.db.get(disputes));
      const text = disputeOf(disputed ? (await messageFor(ctx, disputed)).shown : shown);
      await sendMessage(ctx, thread, { text, disputes: disputes ?? reply._id });
      await ctx.db.patch(thread._id, { usedAt: Date.now() });
    }
    return null;
  },
});

/** All that is kept of a flagged reply, for a file that a checking case can be made from. It may quote the book. */
export const exported = query({
  args: { reply: v.id("messages") },
  returns: v.object({ flaggedAt: v.number(), repliedAt: v.number(), reasons, model, effort, turnsBefore, reply, request }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    // The reply itself may be gone, because an edit replaced it.
    const record = await recordOf(ctx, args.reply);
    if (!record || !(await isInProject(ctx, owner, record))) {
      await requireMessage(ctx, owner, args.reply);
      throw new ConvexError({ code: "NOT_FLAGGED", message: "This reply hasn't been reported." });
    }
    const { repliedAt = (await requireMessage(ctx, owner, args.reply))._creationTime } = record;
    const { _creationTime: flaggedAt, reasons, model, effort, turnsBefore, reply, request } = record;
    return { flaggedAt, repliedAt, reasons, model, effort, turnsBefore, reply, request };
  },
});

/** The replies in a Thread that were flagged, oldest flag first. It is an action, because one query can't read them all. */
export const inThread = action({
  args: { thread: v.id("threads") },
  returns: v.array(v.id("messages")),
  handler: async (ctx, { thread }) => {
    const owner = await requireOwner(ctx);
    const replies: Id<"messages">[] = [];
    let cursor: string | null = null;
    do {
      const page: FlaggedPage = await ctx.runQuery(internal.flags.someInThread, { owner, thread, cursor });
      replies.push(...page.replies);
      cursor = page.next;
    } while (cursor !== null);
    return replies;
  },
});

const flaggedPage = v.object({ replies: v.array(v.id("messages")), next: v.union(v.string(), v.null()) });
type FlaggedPage = Infer<typeof flaggedPage>;

export const someInThread = internalQuery({
  args: { owner: v.string(), thread: v.id("threads"), cursor: v.union(v.string(), v.null()) },
  returns: flaggedPage,
  handler: async (ctx, { owner, thread, cursor }) => {
    const { project } = await requireThread(ctx, owner, thread);
    const { page, isDone, continueCursor } = await ctx.db
      .query("flaggedReplies")
      .withIndex("by_project", (q) => q.eq("project", project))
      .paginate({ numItems: LOOKED_AT_ONCE, maximumBytesRead: BYTES_AT_ONCE, cursor });
    const replies = [];
    for (const { message, thread: kept } of page) {
      // One from before the app kept its Thread still has its message.
      if ((kept ?? (await ctx.db.get(message))?.thread) === thread) replies.push(message);
    }
    return { replies, next: isDone ? null : continueCursor };
  },
});

/** What the Learner says by pressing "Judged me wrongly" on the reply to this message. */
export function disputeOf(message: string) {
  const line = message.replaceAll(/\s+/g, " ");
  const quoted = line.length <= MAX_QUOTED ? line : `${line.slice(0, MAX_QUOTED).replace(/\s+\S*$|[\uD800-\uDBFF]$/, "")}…`;
  return `I think you judged me wrongly when I wrote “${quoted}”. Please check it again.`;
}

function recordOf(ctx: QueryCtx, message: Id<"messages">) {
  return ctx.db
    .query("flaggedReplies")
    .withIndex("by_message", (q) => q.eq("message", message))
    .first();
}

/** The reply, with what the model was sent for it. */
async function copyOf(ctx: QueryCtx, reply: Doc<"messages">) {
  const history = await historyOf(ctx, reply.thread, reply);
  const { shown, sent, judged, citations, model, effort } = reply;
  // The photos are the Learner's, and may be gone before this is. Only their text is judged. The pictures of pages can be drawn again.
  const messages = [...asSent(history), ...lookupsOf(reply)].map(({ photos, ...message }) => ({ ...message, ...(photos && { photos: photos.length }) }));
  return {
    message: reply._id,
    repliedAt: reply._creationTime,
    model,
    effort,
    reply: { shown, sent, judged, citations },
    turnsBefore: history.messages.map(({ role, shown, judged }) => ({ role, shown, judged })),
    request: { system: SYSTEM, messages },
  };
}
