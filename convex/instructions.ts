/**
 * The Learner's Instructions: how the tutor should write, for every Project and for
 * one. The tutor gets them with a message, and what they can't change is in
 * tutorPrompt.ts. Nothing else that is asked of a model has them.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { History } from "./history";
import { requireOwner, requireProject } from "./owner";
import { instructions } from "./schema";
import { changeSettings, settingsOf } from "./settings";

export type Instructions = Infer<typeof instructions>;
/** Those that a message brings, and whether the model was sent any before. */
export type NewInstructions = { now: Instructions; replaces: boolean };

// Of each text, in characters. Both together then take about 8,000 of the 60,000 tokens at
// which a Thread is shortened.
const MAX_LENGTH = 10_000;

/** Both texts as the Learner wrote them, each empty until then. */
export const get = query({
  args: { project: v.id("projects") },
  returns: instructions,
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    return await writtenFor(ctx, { owner, project });
  },
});

/** Keeps the text for one Project, or for every Project if none is given. */
export const save = mutation({
  args: { project: v.optional(v.id("projects")), text: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, text }) => {
    const owner = await requireOwner(ctx);
    if (project) await requireProject(ctx, owner, project);
    if (text.length > MAX_LENGTH) {
      const [most, length] = [MAX_LENGTH, text.length].map((n) => n.toLocaleString("en"));
      throw new ConvexError({
        code: "INSTRUCTIONS_TOO_LONG",
        message: `This isn't saved. It has ${length} characters, and more than ${most} would leave too little room for the thread.`,
      });
    }
    if (project) await ctx.db.patch(project, { instructions: text });
    else await changeSettings(ctx, owner, { instructions: text });
    return null;
  },
});

async function writtenFor(ctx: QueryCtx, { owner, project }: Pick<Doc<"threads">, "owner" | "project">): Promise<Instructions> {
  const everyProject = (await settingsOf(ctx.db, owner))?.instructions ?? "";
  return { everyProject, project: (await ctx.db.get(project))?.instructions ?? "" };
}

/** Those for the Thread's next message, unless the model has them as they are now. */
export async function newInstructions(ctx: QueryCtx, thread: Doc<"threads">, history: History): Promise<NewInstructions | undefined> {
  const { everyProject, project } = await writtenFor(ctx, thread);
  const now = { everyProject: everyProject.trim(), project: project.trim() };
  const had = lastSent(history);
  if (now.everyProject === (had?.everyProject ?? "") && now.project === (had?.project ?? "")) return undefined;
  return { now, replaces: had !== undefined };
}

/** Those that the model goes by, unless it has none. */
export function instructionsHad(history: History) {
  const last = lastSent(history);
  return last?.everyProject || last?.project ? last : undefined;
}

/** The last that the model was sent. Both are empty if that told it that they were cleared. */
function lastSent({ restart, messages }: History): Instructions | undefined {
  return messages.findLast(({ instructions }) => instructions)?.instructions ?? restart?.instructions;
}
