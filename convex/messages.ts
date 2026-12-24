import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type MutationCtx, query, type QueryCtx } from "./_generated/server";
import { requireOwner } from "./owner";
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

/** A Thread's messages, newest first, so that a long one is read from its end. */
export const list = query({
  args: { thread: v.id("threads"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ _id: v.id("messages"), role, shown, model, status, problem }),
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

function asShown({ _id, role, shown, model, status, problem }: Doc<"messages">) {
  return { _id, role, shown, model, status, problem };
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

/** Saves the message and an empty reply, which `reply.write` then fills in. */
export async function sendMessage(
  ctx: MutationCtx,
  owner: string,
  thread: Id<"threads">,
  text: string,
) {
  const last = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread))
    .order("desc")
    .first();
  if (last?.status === "writing") {
    throw new ConvexError({
      code: "STILL_WRITING",
      message: "Wait until the tutor has finished its reply.",
    });
  }
  const n = (last?.n ?? 0) + 1;
  await ctx.db.insert("messages", {
    owner,
    thread,
    n,
    role: "learner",
    shown: text,
    sent: text,
    status: "complete",
  });
  const reply = await ctx.db.insert("messages", {
    owner,
    thread,
    n: n + 1,
    role: "tutor",
    shown: "",
    sent: "",
    status: "writing",
  });
  // Scheduled, so it carries on when the page closes.
  await ctx.scheduler.runAfter(0, internal.reply.write, { reply });
}

async function requireThread(ctx: QueryCtx, owner: string, id: Id<"threads">) {
  const thread = await ctx.db.get(id);
  if (thread?.owner !== owner) {
    throw new ConvexError({ code: "NO_THREAD", message: "This Thread doesn't exist." });
  }
}
