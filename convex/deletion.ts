/**
 * Takes away what was in a deleted Project or Thread, or a removed Source. Its own record is gone by
 * then, and nothing can be opened without that, so the Learner never sees half of
 * it. The rest goes in steps, because a whole book is too much for one, and a
 * Thread may be. Convex keeps the appointment for the next step through a restart.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { goOnWithPages, startOthers, stopJobs } from "./jobs";
import { isHalfUsed } from "./limits";
import { keepName } from "./spending";

// Each takes a few calls to the database, and a function has a second for its own work.
const MOST_AT_ONCE = 500;

/** Deletes a Project, and ends all work for it at once. What was spent on it stays, under its last name. */
export async function deleteProject(ctx: MutationCtx, project: Id<"projects">) {
  await keepName(ctx, sure(await ctx.db.get(project)));
  await ctx.db.delete(project);
  await stopJobs(ctx, { project });
  await clear(ctx, project);
}

async function clear(ctx: MutationCtx, project: Id<"projects">) {
  // On its own, because it looks at replies that may be changing many times a second.
  // Convex would have to repeat the deletion, and might give up.
  await ctx.scheduler.runAfter(0, internal.reply.drop, { project });
  await ctx.scheduler.runAfter(0, internal.deletion.clearJobs, { project });
}

/**
 * Deletes a Thread. Its results are in the log, which stays. A reply that is being
 * written ends by itself, because it is for nothing without the Thread.
 */
export async function deleteThread(ctx: MutationCtx, thread: Id<"threads">) {
  await ctx.db.delete(thread);
  await ctx.scheduler.runAfter(0, internal.deletion.clearThread, { thread });
}

/** Clears the text of a Source whose record and Chapters are gone, and ends all work for it at once. */
export async function clearSource(ctx: MutationCtx, source: Id<"sources">) {
  await stopJobs(ctx, { source });
  await ctx.scheduler.runAfter(0, internal.deletion.clearSourceJobs, { source });
}

/** Goes on with the deletions that lost their next step. */
export async function carryOnDeleting(ctx: MutationCtx) {
  for (const source of await lostSources(ctx)) await clearSource(ctx, source);
  for (const project of await halfDeleted(ctx)) await clear(ctx, project);
  await ctx.scheduler.runAfter(0, internal.deletion.clearLostThreads, {});
}

/** The Projects that are gone but have records left, found by going from one Project to the next in each table. */
async function halfDeleted({ db }: QueryCtx) {
  const gone = new Set<Id<"projects">>();
  // A refit or a choice in the log has no Project, and comes before those that have one.
  for (const table of ["jobs", "threads", "sources", "log", "links", "concepts", "flaggedReplies"] as const) {
    let last: Id<"projects"> | undefined;
    for (;;) {
      const after = last;
      const record = await db
        .query(table)
        .withIndex("by_project", (q) => q.gt("project", after))
        .first();
      if (!record?.project) break;
      last = record.project;
      if (!(await db.get(last))) gone.add(last);
    }
  }
  return gone;
}

/** The Sources that are gone but have records left, found in the same way. Those of a deleted Project may be among them. */
async function lostSources({ db }: QueryCtx) {
  const gone = new Set<Id<"sources">>();
  for (const table of ["jobs", "pages", "positions", "passages", "bookPages"] as const) {
    let last: Id<"sources"> | undefined;
    for (;;) {
      const after = last;
      const record = await db
        .query(table)
        .withIndex("by_source", (q) => q.gt("source", after))
        .first();
      if (!record?.source) break;
      last = record.source;
      if (!(await db.get(last))) gone.add(last);
    }
  }
  return gone;
}

/** Its jobs go before the rest, because those of other Projects may be waiting behind them. */
export const clearJobs = internalMutation({
  args: { project: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const jobs = ctx.db.query("jobs").withIndex("by_project", (q) => q.eq("project", project));
    if (await deleteSome(ctx, jobs)) {
      await ctx.scheduler.runAfter(0, internal.deletion.clearJobs, { project });
    } else {
      await startOthers(ctx);
      await ctx.scheduler.runAfter(0, internal.deletion.clearRest, { project });
    }
    return null;
  },
});

export const clearRest = internalMutation({
  args: { project: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    if (await deleteSome(ctx, recordsOf(ctx, project))) {
      await ctx.scheduler.runAfter(0, internal.deletion.clearRest, { project });
    }
    return null;
  },
});

/** Its jobs go first here too. */
export const clearSourceJobs = internalMutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, { source }) => {
    const jobs = ctx.db.query("jobs").withIndex("by_source", (q) => q.eq("source", source));
    if (await deleteSome(ctx, jobs)) {
      await ctx.scheduler.runAfter(0, internal.deletion.clearSourceJobs, { source });
    } else {
      await startOthers(ctx);
      await ctx.scheduler.runAfter(0, internal.deletion.clearSourceText, { source });
    }
    return null;
  },
});

export const clearSourceText = internalMutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, { source }) => {
    if (await deleteSome(ctx, textOf(ctx, source))) {
      await ctx.scheduler.runAfter(0, internal.deletion.clearSourceText, { source });
    }
    return null;
  },
});

export const clearThread = internalMutation({
  args: { thread: v.id("threads") },
  returns: v.null(),
  handler: async (ctx, { thread }) => {
    if (await deleteSome(ctx, recordsOfThread(ctx, thread))) {
      await ctx.scheduler.runAfter(0, internal.deletion.clearThread, { thread });
    } else {
      // They wait for a reply that is being written, and there may have been one.
      await goOnWithPages(ctx);
    }
    return null;
  },
});

/** Clears the Threads that are gone but have messages left. It goes from one Thread to the next, some at a time. */
export const clearLostThreads = internalMutation({
  args: { after: v.optional(v.id("threads")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    let last = args.after;
    for (let count = 0; count < MOST_AT_ONCE && !(await isHalfUsed(ctx)); count++) {
      const after = last;
      const message = await ctx.db
        .query("messages")
        .withIndex("by_thread", (q) => (after === undefined ? q : q.gt("thread", after)))
        .first();
      if (!message) return null;
      last = message.thread;
      if (!(await ctx.db.get(last))) await ctx.scheduler.runAfter(0, internal.deletion.clearThread, { thread: last });
    }
    await ctx.scheduler.runAfter(0, internal.deletion.clearLostThreads, { after: last });
    return null;
  },
});

/** What a deleted Thread leaves. Its messages come last, because the rest is found by them. */
async function* recordsOfThread({ db }: QueryCtx, thread: Id<"threads">) {
  yield* db.query("restarts").withIndex("by_thread", (q) => q.eq("thread", thread));
  // Also those whose reply an edit replaced. The others below are from before the app kept their Thread.
  yield* db.query("flaggedReplies").withIndex("by_thread", (q) => q.eq("thread", thread));
  for await (const message of db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread))) {
    yield* db.query("flaggedReplies").withIndex("by_message", (q) => q.eq("message", message._id));
    yield message;
  }
}

/** The passages come first, so that a search has them in its way for as short as possible. */
async function* textOf({ db }: QueryCtx, source: Id<"sources">) {
  yield* db.query("passages").withIndex("by_source", (q) => q.eq("source", source));
  yield* db.query("pages").withIndex("by_source", (q) => q.eq("source", source));
  yield* db.query("positions").withIndex("by_source", (q) => q.eq("source", source));
  yield* db.query("bookPages").withIndex("by_source", (q) => q.eq("source", source));
}

/** Everything in a Project but its jobs. What others are found by comes after them. */
async function* recordsOf(ctx: QueryCtx, project: Id<"projects">) {
  const { db } = ctx;
  for await (const thread of db.query("threads").withIndex("by_project", (q) => q.eq("project", project))) {
    yield* db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread._id));
    yield* db.query("restarts").withIndex("by_thread", (q) => q.eq("thread", thread._id));
    yield thread;
  }
  for await (const source of db.query("sources").withIndex("by_project", (q) => q.eq("project", project))) {
    yield* textOf(ctx, source._id);
    yield* db.query("chapters").withIndex("by_source", (q) => q.eq("source", source._id));
    yield source;
  }
  yield* db.query("log").withIndex("by_project", (q) => q.eq("project", project));
  yield* db.query("links").withIndex("by_project", (q) => q.eq("project", project));
  yield* db.query("concepts").withIndex("by_project", (q) => q.eq("project", project));
  yield* db.query("flaggedReplies").withIndex("by_project", (q) => q.eq("project", project));
}

/** Deletes the first of these records with their files, and says if there may be more. */
async function deleteSome(ctx: MutationCtx, records: AsyncIterable<Doc<TableNames>>) {
  let count = 0;
  for await (const record of records) {
    if ("file" in record) await ctx.storage.delete(record.file);
    if ("photos" in record) for (const photo of record.photos ?? []) await ctx.storage.delete(photo);
    await ctx.db.delete(record._id);
    count++;
    if (count === MOST_AT_ONCE || (await isHalfUsed(ctx))) return true;
  }
  return false;
}
