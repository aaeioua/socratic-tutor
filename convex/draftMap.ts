"use node";

import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { GOAL_SYSTEM, goalRequest } from "./goalPrompt";
import { askForJob, attempt } from "./jobs";

/** Drafts the Concept Map for a job's goal, with one request. */
export const run = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt): Promise<null> => {
    const request = goalRequest(await ctx.runQuery(internal.draftedMap.work, attempt));
    const answer = await askForJob(ctx, attempt, "concept_map", { system: GOAL_SYSTEM, text: request.text });
    if ("problem" in answer) {
      const { problem, broken } = answer;
      await ctx.runMutation(internal.draftedMap.putOff, { ...attempt, problem, broken });
      return null;
    }
    const { reply, nearLimit } = answer;
    const draft = request.read(reply);
    if (!draft) {
      console.error("The model's draft of a map made no sense:", reply.slice(0, 1000));
      const problem = { message: "The model's draft of a map made no sense." };
      await ctx.runMutation(internal.draftedMap.putOff, { ...attempt, problem, broken: true, nearLimit });
    } else if ("noMap" in draft) await ctx.runMutation(internal.draftedMap.refuse, { ...attempt, why: draft.noMap, nearLimit });
    else await ctx.runMutation(internal.draftedMap.finish, { ...attempt, ...draft, nearLimit });
    return null;
  },
});
