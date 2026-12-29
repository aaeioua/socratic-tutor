/**
 * What the Learner wants to learn, in their own words. A Project can begin with that alone: a model drafts its
 * Concept Map, and the tutor teaches from general knowledge until there is a Source.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { sure } from "./checks";
import { addDraft, draftFor, findingState, FINDING_STATES, latestDraft, problemOf } from "./jobs";
import { requireOwner, requireProject, requireThread } from "./owner";
import { problem } from "./schema";
import { leadForNew } from "./teachingSettings";
import { titleFrom } from "./threads";

const MAX_LENGTH = 2000;

/** How far the draft of a map has got, how many of its Concepts are new, and how many were on the map. */
const progressOfDraft = v.object({ state: findingState, problem: v.optional(problem), added: v.number(), matched: v.number() });

/** Starts a Project from a goal, with a Thread in which the Learner can write while the map is drafted. */
export const start = mutation({
  args: { goal: v.string() },
  returns: v.object({ project: v.id("projects"), thread: v.id("threads") }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const goal = checkedGoal(args.goal);
    const title = titleFrom(goal);
    const project = await ctx.db.insert("projects", { owner, name: title, goal, namedByGoal: true });
    const draft = await addDraft(ctx, { owner, project }, { kind: "draft_map", goal });
    const lead = await leadForNew(ctx, { owner, project });
    const thread = await ctx.db.insert("threads", { owner, project, title, lead, draft, usedAt: Date.now() });
    return { project, thread };
  },
});

/** How the draft goes that a Thread was started with, and for which goal. Null for any other Thread. */
export const progress = query({
  args: { thread: v.id("threads") },
  returns: v.union(v.null(), progressOfDraft.extend({ goal: v.string() })),
  handler: async (ctx, args) => {
    const { draft } = await requireThread(ctx, await requireOwner(ctx), args.thread);
    const job = draft && (await ctx.db.get(draft));
    return job?.task.kind === "draft_map" ? { ...howFar(job), goal: job.task.goal } : null;
  },
});

/** Drafts the map now that a Thread was started with, if that waits or failed. Another goal takes the place of the Project's. */
export const tryAgain = mutation({
  args: { thread: v.id("threads"), goal: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { _id, project, title, draft } = await requireThread(ctx, await requireOwner(ctx), args.thread);
    const other = args.goal === undefined ? undefined : checkedGoal(args.goal);
    const job = draft && (await ctx.db.get(draft));
    if (job?.task.kind !== "draft_map") {
      throw new ConvexError({ code: "NO_DRAFT", message: "This thread wasn't started from a goal." });
    }
    // It was done just before the Learner pressed.
    if (job.status === "done") return null;
    if (other !== undefined) {
      const { namedByGoal } = sure(await ctx.db.get(project));
      await ctx.db.patch(project, { goal: other, ...(namedByGoal && { name: titleFrom(other) }) });
      // Unless they have named the Thread.
      if (title === titleFrom(job.task.goal)) await ctx.db.patch(_id, { title: titleFrom(other) });
    }
    await draftFor(ctx, job, other ?? job.task.goal);
    return null;
  },
});

/** A Project's goal, empty if it has none, and how the last draft for it goes or went, unless that was for another one. */
export const get = query({
  args: { project: v.id("projects") },
  returns: v.object({ goal: v.string(), draft: v.optional(progressOfDraft) }),
  handler: async (ctx, { project }) => {
    await requireProject(ctx, await requireOwner(ctx), project);
    const goal = sure(await ctx.db.get(project)).goal ?? "";
    const job = await latestDraft(ctx, project);
    const isForThis = job?.task.kind === "draft_map" && job.task.goal === goal.trim();
    return { goal, draft: isForThis ? howFar(job) : undefined };
  },
});

/** Keeps the goal, or that there is none. The map stays as it is. */
export const save = mutation({
  args: { project: v.id("projects"), goal: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, goal }) => {
    await requireProject(ctx, await requireOwner(ctx), project);
    requireShort(goal);
    await ctx.db.patch(project, { goal: goal.trim() === "" ? undefined : goal });
    return null;
  },
});

/** Drafts Concepts for the goal that the map lacks. Nothing that is on it changes. */
export const addConcepts = mutation({
  args: { project: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    const goal = checkedGoal(sure(await ctx.db.get(project)).goal ?? "");
    const job = await latestDraft(ctx, project);
    if (job && job.status !== "done") await draftFor(ctx, job, goal);
    else await addDraft(ctx, { owner, project }, { kind: "draft_map", goal });
    return null;
  },
});

function howFar(job: Doc<"jobs">) {
  const { added, stayed } = job.outcome ?? { added: 0, stayed: 0 };
  return { state: FINDING_STATES[job.status], problem: problemOf(job), added, matched: stayed };
}

function checkedGoal(written: string) {
  const goal = written.trim();
  if (goal === "") throw new ConvexError({ code: "GOAL_EMPTY", message: "Write what you want to learn first." });
  requireShort(goal);
  return goal;
}

function requireShort(goal: string) {
  if (goal.length <= MAX_LENGTH) return;
  const [most, length] = [MAX_LENGTH, goal.length].map((n) => n.toLocaleString("en"));
  throw new ConvexError({ code: "GOAL_TOO_LONG", message: `This isn't saved. It has ${length} characters. Use ${most} or fewer.` });
}
