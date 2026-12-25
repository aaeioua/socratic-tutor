/** What the Learner says is wrong with a reply. It is kept here, to become a checking case, and sent nowhere. */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { asSent, historyOf, lookupsOf, messageFor } from "./history";
import { requireMessage, sendMessage } from "./messages";
import { requireOwner, requireThread } from "./owner";
import schema, { flagReason } from "./schema";
import { SYSTEM } from "./tutorPrompt";

// Of the message that was judged, in characters.
const MAX_QUOTED = 200;

const { reasons, model, reply, turnsBefore, request } = schema.tables.flaggedReplies.validator.fields;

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

    const thread = await requireThread(ctx, owner, reply.thread);
    const reasons = [...flagged, args.reason];
    const record = await recordOf(ctx, reply._id);
    if (record) await ctx.db.patch(record._id, { reasons });
    else await ctx.db.insert("flaggedReplies", { owner, project: thread.project, reasons, ...(await copyOf(ctx, reply)) });
    await ctx.db.patch(reply._id, { flagged: reasons });

    if (args.reason === "judged_wrongly") {
      const { shown, disputes } = await messageFor(ctx, reply);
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
  returns: v.object({ flaggedAt: v.number(), repliedAt: v.number(), reasons, model, turnsBefore, reply, request }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { _id, _creationTime: repliedAt } = await requireMessage(ctx, owner, args.reply);
    const record = await recordOf(ctx, _id);
    if (!record) throw new ConvexError({ code: "NOT_FLAGGED", message: "This reply hasn't been reported." });
    const { _creationTime: flaggedAt, reasons, model, turnsBefore, reply, request } = record;
    return { flaggedAt, repliedAt, reasons, model, turnsBefore, reply, request };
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
  const { shown, sent, judged, citations, model } = reply;
  return {
    message: reply._id,
    model,
    reply: { shown, sent, judged, citations },
    turnsBefore: history.messages.map(({ role, shown, judged }) => ({ role, shown, judged })),
    request: { system: SYSTEM, messages: [...asSent(history), ...lookupsOf(reply)] },
  };
}
