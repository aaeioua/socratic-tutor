"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { askForJob, attempt } from "./jobs";
import { OFFER_SYSTEM, offerRequest } from "./offerPrompt";

/** Has a model write the Concept that a job is to add, with one request. */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt): Promise<null> => {
    const offered = await ctx.runQuery(internal.offeredConcept.work, attempt);
    if (!offered) {
      await ctx.runMutation(internal.offeredConcept.drop, attempt);
      return null;
    }
    const request = offerRequest(offered);
    const answer = await askForJob(ctx, attempt, "concept_map", { system: OFFER_SYSTEM, text: request.text });
    if ("problem" in answer) {
      await ctx.runMutation(internal.offeredConcept.fail, { ...attempt, problem: answer.problem });
      return null;
    }
    const { reply, nearLimit } = answer;
    const addition = request.read(reply);
    if (addition) await ctx.runMutation(internal.offeredConcept.finish, { ...attempt, addition, nearLimit });
    else {
      console.error("The model's Concept made no sense:", reply.slice(0, 1000));
      const problem = { message: "The model's answer made no sense." };
      await ctx.runMutation(internal.offeredConcept.fail, { ...attempt, problem, nearLimit });
    }
    return null;
  },
});
