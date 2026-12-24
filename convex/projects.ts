import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireOwner } from "./owner";

const MAX_NAME_LENGTH = 200;
const MAX_LISTED = 1000;

/** Adds a Project and returns its ID. */
export const create = mutation({
  args: { name: v.string() },
  returns: v.id("projects"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const name = args.name.trim();
    if (name === "") {
      throw new ConvexError({ code: "NAME_MISSING", message: "Give the Project a name." });
    }
    if (name.length > MAX_NAME_LENGTH) {
      throw new ConvexError({
        code: "NAME_TOO_LONG",
        message: `Use a name of ${MAX_NAME_LENGTH} characters or fewer.`,
      });
    }
    return await ctx.db.insert("projects", { owner, name });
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
