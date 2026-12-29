import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery, mutation, query } from "./_generated/server";
import { deleteProject } from "./deletion";
import { requireOwner, requireProject } from "./owner";
import { MAX_NAME_LENGTH } from "./shortName";
import { addSource, sourceName, sentFile } from "./sources";

const MAX_LISTED = 1000;
const COUNTED_AT_ONCE = 1000;
// Convex allows 16 MiB, and a record has 1 MiB at most.
const BYTES_AT_ONCE = 8 * 1024 * 1024;

/** Starts a Project from its first Source, and names it after that. */
export const create = mutation({
  args: sentFile,
  returns: v.object({ project: v.id("projects"), source: v.id("sources") }),
  handler: async (ctx, sent) => {
    const owner = await requireOwner(ctx);
    const project = await ctx.db.insert("projects", { owner, name: sourceName(sent) });
    const source = await addSource(ctx, { owner, project, ...sent });
    await ctx.db.patch(project, { namedAfter: source });
    return { project, source };
  },
});

/** The owner's Projects, newest first. */
export const list = query({
  args: {},
  returns: v.array(v.object({ _id: v.id("projects"), name: v.string() })),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .order("desc")
      .take(MAX_LISTED);
    return projects.map(({ _id, name }) => ({ _id, name }));
  },
});

export const rename = mutation({
  args: { project: v.id("projects"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, name }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    await ctx.db.patch(project, { name: checkedName(name, "project"), namedAfter: undefined, namedByGoal: undefined });
    return null;
  },
});

const counted = v.union(v.literal("threads"), v.literal("sources"), v.literal("concepts"), v.literal("results"));

/** How much goes with a Project if it is deleted. It is an action, because one query can't read every result. */
export const contents = action({
  args: { project: v.id("projects") },
  returns: v.object({ threads: v.number(), sources: v.number(), concepts: v.number(), results: v.number() }),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    const count = async (what: Infer<typeof counted>) => {
      let total = 0;
      let cursor: string | null = null;
      do {
        const some: Counted = await ctx.runQuery(internal.projects.countSome, { owner, project, what, cursor });
        total += some.count;
        cursor = some.next;
      } while (cursor !== null);
      return total;
    };
    const [threads, sources, concepts, results] = await Promise.all([
      count("threads"),
      count("sources"),
      count("concepts"),
      count("results"),
    ]);
    return { threads, sources, concepts, results };
  },
});

type Counted = { count: number; next: string | null };

export const countSome = internalQuery({
  args: { owner: v.string(), project: v.id("projects"), what: counted, cursor: v.union(v.string(), v.null()) },
  returns: v.object({ count: v.number(), next: v.union(v.string(), v.null()) }),
  handler: async (ctx, { owner, project, what, cursor }) => {
    await requireProject(ctx, owner, project);
    const some = { numItems: COUNTED_AT_ONCE, maximumBytesRead: BYTES_AT_ONCE, cursor };
    const { page, isDone, continueCursor } =
      what === "results"
        ? await ctx.db
            .query("log")
            .withIndex("by_type", (q) => q.eq("project", project).eq("entry.type", "result"))
            .paginate(some)
        : await ctx.db
            .query(what)
            .withIndex("by_project", (q) => q.eq("project", project))
            .paginate(some);
    // The Learner counts only the Concepts on the map.
    const shown = page.filter((one) => !("deleted" in one && one.deleted) && !("merged" in one && one.merged));
    return { count: shown.length, next: isDone ? null : continueCursor };
  },
});

/** Deletes a Project with everything in it. */
export const remove = mutation({
  args: { project: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    await deleteProject(ctx, project);
    return null;
  },
});

/** Returns the name of a thing without the space around it, or refuses it. */
export function checkedName(name: string, thing: "project" | "thread" | "concept") {
  const clean = name.trim();
  if (clean === "") {
    throw new ConvexError({ code: "NAME_EMPTY", message: `A ${thing} needs a name.` });
  }
  if (clean.length > MAX_NAME_LENGTH) {
    throw new ConvexError({ code: "NAME_TOO_LONG", message: `Use ${MAX_NAME_LENGTH} characters or fewer.` });
  }
  return clean;
}
