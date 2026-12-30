/**
 * Which model does each of the three jobs, and with how much effort, for the whole install.
 * The finer jobs that a request can have follow these three.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { offeredModels } from "./model";
import type { ModelRequest, OfferedModel, Which } from "./model";
import { requireOwner } from "./owner";
import { chosenModel, effortLevel, offeredModel, which } from "./schema";
import { changeSettings, settingsOf } from "./settings";

const settingJob = v.union(v.literal("tutoring"), v.literal("concept_map"), v.literal("reading"));
type Chosen = Infer<typeof chosenModel>;

const inUse = v.object({ tutoring: chosenModel, concept_map: chosenModel, reading: chosenModel });

const CLAUDE: Omit<OfferedModel, "model"> = { levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true };
const DEFAULTS: Infer<typeof inUse> = {
  tutoring: { model: "claude-sonnet-5-6", effort: "low", ...CLAUDE },
  concept_map: { model: "claude-sonnet-5-6", effort: "low", ...CLAUDE },
  // With less, it got a table wrong and wrote remarks of its own into the page.
  reading: { model: "claude-haiku-5-5", effort: "high", ...CLAUDE },
};

/** The model and effort of each job, with what the model can do. */
export const get = query({
  args: {},
  returns: inUse,
  handler: async (ctx) => await inUseBy(ctx, await requireOwner(ctx)),
});

/** The models that there are to choose from. None if this install has no Claude Code. */
export const offered = action({
  args: {},
  returns: v.array(offeredModel),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await offeredModels();
  },
});

/** Has another model do a job, with the effort that the job starts at. It is an action, because only the model's address knows the models. */
export const chooseModel = action({
  args: { job: settingJob, model: v.string() },
  returns: v.null(),
  handler: async (ctx, { job, model }) => {
    const owner = await requireOwner(ctx);
    const found = (await offeredModels()).find((one) => one.model === model);
    if (!found) throw new ConvexError({ code: "NOT_OFFERED", message: "This model isn't there to choose any more. Reload the page." });
    if (job === "reading" && !found.readsImages) {
      throw new ConvexError({ code: "NO_IMAGES", message: "This model can't read images, so it can't read pages." });
    }
    const effort = levelOf(found, DEFAULTS[job].effort);
    await ctx.runMutation(internal.modelSettings.save, { owner, job, chosen: { ...found, effort } });
    return null;
  },
});

export const save = internalMutation({
  args: { owner: v.string(), job: settingJob, chosen: chosenModel },
  returns: v.null(),
  handler: async (ctx, { owner, job, chosen }) => {
    const settings = await settingsOf(ctx.db, owner);
    await changeSettings(ctx, owner, { models: { ...settings?.models, [job]: chosen } });
    return null;
  },
});

/** Changes how much effort a job's model puts in, to a level that it has. */
export const chooseEffort = mutation({
  args: { job: settingJob, effort: effortLevel },
  returns: v.null(),
  handler: async (ctx, { job, effort }) => {
    const owner = await requireOwner(ctx);
    const now = await inUseBy(ctx, owner);
    if (!now[job].levels.includes(effort)) {
      throw new ConvexError({ code: "NO_SUCH_LEVEL", message: "This model doesn't have that level of effort." });
    }
    const settings = await settingsOf(ctx.db, owner);
    await changeSettings(ctx, owner, { models: { ...settings?.models, [job]: { ...now[job], effort } } });
    return null;
  },
});

/** For an action that asks a model for something. */
export const forJob = internalQuery({
  args: { owner: v.string(), job: v.union(v.literal("concept_map"), v.literal("photos")) },
  returns: which,
  handler: async (ctx, { owner, job }) => await modelFor(ctx, owner, job),
});

async function inUseBy({ db }: QueryCtx, owner: string) {
  return { ...DEFAULTS, ...(await settingsOf(db, owner))?.models };
}

/** The model that does a job now, and with how much effort. */
export async function modelFor(ctx: QueryCtx, owner: string, job: ModelRequest["job"]): Promise<Which> {
  const { tutoring, concept_map, reading } = await inUseBy(ctx, owner);
  if (job === "concept_map") return whichOf(concept_map);
  if (job === "reading") return whichOf(reading);
  if (job === "tutoring" || job === "judging") return whichOf(tutoring);
  // Photos, and pages that the Learner has read again by the model for tutoring. With less, it put a mistake in a photo right and marked fewer of the signs it wasn't sure of.
  const reader = tutoring.readsImages ? tutoring : reading;
  return { model: reader.model, effort: levelOf(reader, "high") };
}

/** Whether the tutor can be sent photos and pictures of pages. */
export async function tutorReadsImages(ctx: QueryCtx, owner: string) {
  return (await inUseBy(ctx, owner)).tutoring.readsImages;
}

function whichOf({ model, effort }: Chosen): Which {
  return { model, effort };
}

/** This level if the model has it. Otherwise none is asked for, and the model goes by its own default. */
function levelOf({ levels }: Pick<OfferedModel, "levels">, level: Chosen["effort"]) {
  return level && levels.includes(level) ? level : undefined;
}
