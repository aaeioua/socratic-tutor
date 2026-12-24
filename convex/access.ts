import { v } from "convex/values";
import { action } from "./_generated/server";
import { accessProblem } from "./model";
import { requireOwner } from "./owner";
import { problem } from "./schema";

/** Says before the Learner writes anything why it couldn't be answered, or null. */
export const check = action({
  args: {},
  returns: v.union(problem, v.null()),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await accessProblem();
  },
});
