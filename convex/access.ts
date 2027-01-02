import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, query } from "./_generated/server";
import { isFree, isNearlyOut } from "./freeModels";
import { trainingProblem } from "./freeTraining";
import { currentAccess, hasClaude, NO_CLAUDE } from "./model";
import { askedFor } from "./modelSettings";
import { NO_OLLAMA, ollamaAddressFor } from "./ollama";
import { keyProblem } from "./openRouterKey";
import { requireOwner } from "./owner";
import { access, cap, freeDay, problem } from "./schema";
import { settingsOf } from "./settings";
import { isNearCap } from "./spendingLimit";

/** Who tutors in a Project, or in every one that has no model of its own, and what keeps OpenRouter or Ollama from it if one is asked. */
export const tutoring = query({
  args: { project: v.optional(v.id("projects")) },
  returns: v.object({
    isOnClaude: v.boolean(),
    // For tutoring or another job, so that the sign-in matters.
    usesClaude: v.boolean(),
    problem: v.optional(problem),
    // The spending limit of the OpenRouter key that tutors here, once it is nearly used up.
    cap: v.optional(cap),
    // Today's free requests, once few are left, if a free model tutors here.
    free: v.optional(freeDay),
  }),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    const asked = await askedFor(ctx, { owner, project });
    const { tutoring } = asked;
    const usesClaude = asked.usesClaude && hasClaude();
    // Said also if only another job is set to Claude, because no sign-in helps.
    const notHere = asked.usesClaude && !hasClaude() ? NO_CLAUDE : undefined;
    if (tutoring.provider === undefined) return { isOnClaude: hasClaude(), usesClaude, problem: notHere };
    if (tutoring.provider === "ollama") {
      const isKnown = ollamaAddressFor(await settingsOf(ctx.db, owner)) !== undefined;
      return { isOnClaude: false, usesClaude, problem: isKnown ? notHere : NO_OLLAMA };
    }
    const now = Date.now();
    const { cap, free } = (await settingsOf(ctx.db, owner))?.openRouterKey ?? {};
    const problem = await keyProblem(ctx, owner);
    if (isFree(tutoring)) {
      const ofTraining = await trainingProblem(ctx, owner, { model: tutoring.model, job: "tutoring" });
      return { isOnClaude: false, usesClaude, problem: problem ?? ofTraining ?? notHere, free: !problem && free && isNearlyOut(free, now) ? free : undefined };
    }
    return { isOnClaude: false, usesClaude, problem: problem ?? notHere, cap: !problem && cap && isNearCap(cap, now) ? cap : undefined };
  },
});

/** Says before the Learner writes anything why Claude couldn't answer it, or that it soon can't. */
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
