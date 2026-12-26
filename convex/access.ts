import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { currentAccess } from "./model";
import { requireOwner } from "./owner";
import { access } from "./schema";

/** Says before the Learner writes anything why it couldn't be answered, or that it soon can't be. */
export const check = action({
  args: {
    // Whether jobs that waited for the Learner to sign in go on if they can. A sign-in can be refused
    // though it seems in order, so a page that asks again and again by itself mustn't start them each time.
    resume: v.boolean(),
  },
  returns: access,
  handler: async (ctx, { resume }) => {
    const owner = await requireOwner(ctx);
    const found = await currentAccess();
    const canAnswer = !found || !("problem" in found);
    if (resume && canAnswer) await ctx.runMutation(internal.jobs.resumeSignedIn, { owner });
    return found;
  },
});
