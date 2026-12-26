/**
 * How the tutor teaches, as far as the Learner can set it, for every Project and for
 * one. Code goes by these, and they stand beside the Instructions on the page.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { requireOwner, requireProject } from "./owner";
import { DEFAULT_STEPS } from "./policy";
import type { Lead, Steps } from "./policy";
import { teachingSettings } from "./schema";
import { changeSettings, settingsOf } from "./settings";

export type TeachingSettings = Infer<typeof teachingSettings>;

const DEFAULTS: TeachingSettings = { ...DEFAULT_STEPS, leadsNewThread: "learner" };

const { explainAfter, asksReasons, leadsNewThread } = teachingSettings.fields;

/** Those for every Project, and the ones in which this Project differs. */
export const get = query({
  args: { project: v.id("projects") },
  returns: v.object({ everyProject: teachingSettings, project: teachingSettings.partial() }),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    return await bothFor(ctx, { owner, project });
  },
});

/** Changes some of them for one Project, or for every Project if none is given. Null has it follow the others again. */
export const change = mutation({
  args: {
    project: v.optional(v.id("projects")),
    explainAfter: v.optional(v.nullable(explainAfter)),
    asksReasons: v.optional(v.nullable(asksReasons)),
    leadsNewThread: v.optional(v.nullable(leadsNewThread)),
  },
  returns: v.null(),
  handler: async (ctx, { project, ...changed }) => {
    const owner = await requireOwner(ctx);
    if (project) await requireProject(ctx, owner, project);
    // A patch takes away what is undefined.
    const change: Partial<TeachingSettings> = Object.fromEntries(
      Object.entries(changed).map(([name, value]) => [name, value ?? undefined]),
    );
    if (project) await ctx.db.patch(project, change);
    else await changeSettings(ctx, owner, change);
    return null;
  },
});

type Place = Pick<Doc<"threads">, "owner" | "project">;

async function bothFor(ctx: QueryCtx, { owner, project }: Place) {
  const everyProject = { ...DEFAULTS, ...settingsIn(await settingsOf(ctx.db, owner)) };
  return { everyProject, project: settingsIn(await ctx.db.get(project)) };
}

/** Those that a record has of its own. */
function settingsIn(record: Partial<TeachingSettings> | null): Partial<TeachingSettings> {
  const { explainAfter, asksReasons, leadsNewThread } = record ?? {};
  return {
    ...(explainAfter !== undefined && { explainAfter }),
    ...(asksReasons !== undefined && { asksReasons }),
    ...(leadsNewThread !== undefined && { leadsNewThread }),
  };
}

/** Those that hold in a Project now. */
async function inForce(ctx: QueryCtx, place: Place): Promise<TeachingSettings> {
  const { everyProject, project } = await bothFor(ctx, place);
  return { ...everyProject, ...project };
}

/** What the policy goes by for a message that is sent now. */
export async function stepsFor(ctx: QueryCtx, place: Place): Promise<Steps> {
  const { explainAfter, asksReasons } = await inForce(ctx, place);
  return { explainAfter, asksReasons };
}

/** Who leads a Thread that is begun now, unless it is a Review. */
export async function leadForNew(ctx: QueryCtx, place: Place): Promise<Lead> {
  return (await inForce(ctx, place)).leadsNewThread;
}
