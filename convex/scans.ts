/**
 * Scans without a text layer, which the app reads by OCR: in which languages, and having one read again in others.
 * The reading itself is in readText.ts.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import { addJob, attempt, forgetJobs, endJob, latestJob, requireAttempt } from "./jobs";
import type { Attempt } from "./jobs";
import { LANGUAGES, MOST_LANGUAGES } from "./languages";
import { requireOwner, requireSource } from "./owner";

const IN_USE = "The app has looked for concepts in this source, and they quote its text, so that stays as it is.";

/** Whether a scan can be read again in other languages, and those that the Learner chose while they are fetched. */
export const get = query({
  args: { source: v.id("sources") },
  returns: v.object({
    canChange: v.boolean(),
    // With the reason if they couldn't be. The text is still the old one then.
    asked: v.optional(v.object({ languages: v.array(v.string()), problem: v.optional(v.string()) })),
  }),
  handler: async (ctx, args) => {
    const source = await requireSource(ctx, await requireOwner(ctx), args.source);
    const job = await latestJob(ctx, source._id, "get_languages");
    const asked = job?.task.kind === "get_languages" ? { languages: job.task.languages, problem: job.problem } : undefined;
    return { canChange: await canChange(ctx, source), asked };
  },
});

/** Has a scan read again in these languages. Until those are here, everything stays as it is. */
export const readIn = mutation({
  args: { source: v.id("sources"), languages: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const source = await requireSource(ctx, owner, args.source);
    if (!source.scan) {
      throw new ConvexError({ code: "NOT_A_SCAN", message: "This source has text of its own, so no language is needed." });
    }
    if (!(await canChange(ctx, source))) throw new ConvexError({ code: "ALREADY_STARTED", message: IN_USE });
    const languages = [...new Set(args.languages)];
    if (languages.length === 0 || languages.length > MOST_LANGUAGES || !languages.every((one) => Object.hasOwn(LANGUAGES, one))) {
      throw new ConvexError({ code: "NO_LANGUAGE", message: `Choose one to ${MOST_LANGUAGES} languages from the list.` });
    }
    const of = { owner, project: source.project, source: source._id };
    // The last choice counts.
    await forgetJobs(ctx, source._id, ["get_languages"]);
    await addJob(ctx, of, { kind: "get_languages", languages });
    return null;
  },
});

/** Once the app has looked for Concepts in a Chapter, they quote the text that there is. */
async function canChange(ctx: QueryCtx, { _id, scan }: Doc<"sources">) {
  return scan !== undefined && !(await latestJob(ctx, _id, "find_concepts"));
}

export const languagesFor = internalQuery({
  args: attempt,
  returns: v.array(v.string()),
  handler: async (ctx, args) => {
    return (await requireGetting(ctx, args)).languages;
  },
});

/** The job of this try, with its languages. */
async function requireGetting(ctx: QueryCtx, args: Attempt) {
  const job = await requireAttempt(ctx, args);
  if (job.task.kind !== "get_languages") throw new Error("This job gets no languages.");
  return { ...job, languages: job.task.languages };
}

export const giveUp = internalMutation({
  args: { ...attempt.fields, problem: v.string() },
  returns: v.null(),
  handler: async (ctx, { problem, ...args }) => {
    await endJob(ctx, await requireAttempt(ctx, args), problem);
    return null;
  },
});

/** Has a job's scan read from its first page in the job's languages. Its Chapters go now, and its old text when its turn comes. */
export const startOver = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    const job = await requireGetting(ctx, args);
    const { owner, project, source, languages } = job;
    // The Learner may have started one meanwhile.
    if (!(await canChange(ctx, sure(await ctx.db.get(source))))) {
      await endJob(ctx, job, IN_USE);
      return null;
    }
    for (const { _id } of await chaptersOf(ctx, source)) await ctx.db.delete(_id);
    await ctx.db.patch(source, {
      status: "waiting",
      scan: { languages },
      problem: undefined,
      pageCount: undefined,
      pagesRead: undefined,
      pagesToRead: undefined,
    });
    // This job by itself, because what runs can't call itself off.
    await ctx.db.delete(job._id);
    // Whatever was done or to be done with the old text.
    await forgetJobs(ctx, source);
    await addJob(ctx, { owner, project, source }, { kind: "read_text" });
    return null;
  },
});
