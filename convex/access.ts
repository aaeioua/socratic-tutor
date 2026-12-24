import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { accessProblem } from "./model";
import { requireOwner } from "./owner";
import { problem } from "./schema";

/** Says before the Learner writes anything why it couldn't be answered, or null. */
export const check = action({
  args: {},
  returns: v.union(problem, v.null()),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const problem = await accessProblem();
    if (!problem) await ctx.runMutation(internal.jobs.resumeSignedIn, { owner });
    return problem;
  },
});
