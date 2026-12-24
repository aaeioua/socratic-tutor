import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireOwner } from "./owner";
import { addSource, nameFrom, sentFile } from "./sources";

const MAX_LISTED = 1000;

/** Starts a Project from its first Source, and names it after the file. */
export const create = mutation({
  args: sentFile,
  returns: v.object({ project: v.id("projects"), source: v.id("sources") }),
  handler: async (ctx, { file, fileName }) => {
    const owner = await requireOwner(ctx);
    const project = await ctx.db.insert("projects", { owner, name: nameFrom(fileName) });
    return { project, source: await addSource(ctx, { owner, project, file, fileName }) };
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
