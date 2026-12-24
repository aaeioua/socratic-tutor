import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { clearSomeText } from "./clearText";

/**
 * The app's own list of long work, because Convex doesn't repeat an action that
 * a restart cuts short. One job runs at a time, the oldest first.
 */

const CHECK_EVERY_MS = 3000;
// A file that brings Convex down must not do so for ever.
const MAX_ATTEMPTS = 3;

/** One try at a job. A try that was given up can't save anything any more. */
export const attempt = v.object({ job: v.id("jobs"), attempt: v.number() });
export type Attempt = Infer<typeof attempt>;

type OfSource = { owner: string; project: Id<"projects">; source: Id<"sources"> };

/** Has a Source's text read when its turn comes. The other kinds of job come later. */
export async function addReading(ctx: MutationCtx, ofSource: OfSource) {
  const task = { kind: "read_text" as const };
  await ctx.db.insert("jobs", { ...ofSource, task, status: "waiting", attempts: 0 });
  await startNext(ctx);
}

/** The job, or an error if this try is over. */
export async function requireAttempt(ctx: QueryCtx, { job: id, attempt }: Attempt) {
  const job = await ctx.db.get(id);
  if (!job || !isRunning(job, attempt)) throw new Error("Another try has taken this one's place.");
  return job;
}

/** Ends a reading, with the reason if the Source can't be read, and starts the next job. */
export async function endReading(ctx: MutationCtx, job: Doc<"jobs">, problem?: string) {
  await ctx.db.patch(job.source, { status: problem ? "failed" : "ready", problem });
  await ctx.db.patch(job._id, { status: problem ? "failed" : "done", problem });
  await startNext(ctx);
}

async function startNext(ctx: MutationCtx) {
  const next = await firstWith(ctx, "waiting");
  if (!next || (await firstWith(ctx, "running"))) return;

  const attempt = { job: next._id, attempt: next.attempts + 1 };
  const run = await ctx.scheduler.runAfter(0, internal.readText.run, attempt);
  await ctx.db.patch(next._id, { status: "running", attempts: attempt.attempt, run });
  await ctx.db.patch(next.source, { status: "reading", pageCount: undefined, pagesRead: undefined });
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.jobs.check, attempt);
}

function firstWith(ctx: QueryCtx, status: Doc<"jobs">["status"]) {
  return ctx.db
    .query("jobs")
    .withIndex("by_status", (q) => q.eq("status", status))
    .first();
}

function isRunning(job: Doc<"jobs">, attempt: number) {
  return job.status === "running" && job.attempts === attempt;
}

/** Whether an action is still to run or running. After a restart it is neither. */
export async function isAlive(ctx: QueryCtx, id: Id<"_scheduled_functions">) {
  const run = await ctx.db.system.get(id);
  return run?.state.kind === "pending" || run?.state.kind === "inProgress";
}

/**
 * Looks in on a running job until it ends, and starts it again if its action is
 * gone. Convex keeps this appointment through a restart.
 */
export const check = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.job);
    if (!job || !isRunning(job, args.attempt)) return null;

    if (job.run && (await isAlive(ctx, job.run))) {
      await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.jobs.check, args);
    } else if (job.attempts < MAX_ATTEMPTS) {
      await ctx.db.patch(job._id, { status: "waiting" });
      await startNext(ctx);
    } else if (await clearSomeText(ctx, job.source)) {
      // Half a book must not turn up in a search.
      await ctx.scheduler.runAfter(0, internal.jobs.check, args);
    } else {
      const problem = `The app tried ${MAX_ATTEMPTS} times and stopped partway each time.`;
      await endReading(ctx, job, problem);
    }
    return null;
  },
});
