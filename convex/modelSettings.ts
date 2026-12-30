/**
 * Which model does each of the three jobs, and with how much effort, for every Project and for one.
 * The finer jobs that a request can have follow these three.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { offeredModels } from "./model";
import type { ModelRequest, OfferedModel, Which } from "./model";
import { requireOwner, requireProject } from "./owner";
import { chosenModel, chosenModels, effortLevel, offeredModel, which } from "./schema";
import { changeSettings, settingsOf } from "./settings";

const settingJob = v.union(v.literal("tutoring"), v.literal("concept_map"), v.literal("reading"));
type SettingJob = Infer<typeof settingJob>;
type Chosen = Infer<typeof chosenModel>;

const inUse = v.object({ tutoring: chosenModel, concept_map: chosenModel, reading: chosenModel });

// Every Project, if none is given.
const project = v.optional(v.id("projects"));
type Place = { owner: string; project?: Id<"projects"> };
type InProject = Pick<Doc<"threads">, "owner" | "project">;

const CLAUDE: Omit<OfferedModel, "model"> = { levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true };
const DEFAULTS: Infer<typeof inUse> = {
  tutoring: { model: "claude-sonnet-5-6", effort: "low", ...CLAUDE },
  concept_map: { model: "claude-sonnet-5-6", effort: "low", ...CLAUDE },
  // With less, it got a table wrong and wrote remarks of its own into the page.
  reading: { model: "claude-haiku-5-5", effort: "high", ...CLAUDE },
};

/** The model and effort of each job for every Project, with what the model can do. */
export const get = query({
  args: {},
  returns: inUse,
  handler: async (ctx) => await inUseBy(ctx, { owner: await requireOwner(ctx) }),
});

/** The same, and those that this Project has of its own. */
export const getForProject = query({
  args: { project: v.id("projects") },
  returns: v.object({ everyProject: inUse, project: chosenModels }),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, project);
    return { everyProject: await inUseBy(ctx, { owner }), project: await chosenIn(ctx, { owner, project }) };
  },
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
  args: { project, job: settingJob, model: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, job, model }) => {
    const owner = await requireOwner(ctx);
    const found = (await offeredModels()).find((one) => one.model === model);
    if (!found) throw new ConvexError({ code: "NOT_OFFERED", message: "This model isn't there to choose any more. Reload the page." });
    if (job === "reading" && !found.readsImages) {
      throw new ConvexError({ code: "NO_IMAGES", message: "This model can't read images, so it can't read pages." });
    }
    const effort = levelOf(found, DEFAULTS[job].effort);
    await ctx.runMutation(internal.modelSettings.save, { owner, project, job, chosen: { ...found, effort } });
    return null;
  },
});

export const save = internalMutation({
  args: { owner: v.string(), project, job: settingJob, chosen: chosenModel },
  returns: v.null(),
  handler: async (ctx, { job, chosen, ...place }) => {
    await requirePlace(ctx, place);
    await change(ctx, place, job, chosen);
    return null;
  },
});

/** Changes how much effort a job's model puts in, to a level that it has. */
export const chooseEffort = mutation({
  args: { project, job: settingJob, effort: effortLevel },
  returns: v.null(),
  handler: async (ctx, { project, job, effort }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    const now = await inUseBy(ctx, place);
    if (!now[job].levels.includes(effort)) {
      throw new ConvexError({ code: "NO_SUCH_LEVEL", message: "This model doesn't have that level of effort." });
    }
    await change(ctx, place, job, { ...now[job], effort });
    return null;
  },
});

/** Has a Project go by the model and effort for every Project again. */
export const follow = mutation({
  args: { project: v.id("projects"), job: settingJob },
  returns: v.null(),
  handler: async (ctx, { project, job }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    await change(ctx, place, job, undefined);
    return null;
  },
});

/** The model that reads the photos of a Project. */
export const forPhotos = internalQuery({
  args: { owner: v.string(), project: v.id("projects") },
  returns: which,
  handler: async (ctx, place) => {
    await requirePlace(ctx, place);
    return await modelFor(ctx, place, "photos");
  },
});

async function requirePlace(ctx: QueryCtx, { owner, project }: Place) {
  if (project) await requireProject(ctx, owner, project);
}

/** The models that were chosen for one Project, or for every Project. */
async function chosenIn({ db }: QueryCtx, { owner, project }: Place): Promise<Infer<typeof chosenModels>> {
  return (project ? await db.get(project) : await settingsOf(db, owner))?.models ?? {};
}

async function inUseBy(ctx: QueryCtx, { owner, project }: Place): Promise<Infer<typeof inUse>> {
  const everyProject = { ...DEFAULTS, ...(await chosenIn(ctx, { owner })) };
  return project ? { ...everyProject, ...(await chosenIn(ctx, { owner, project })) } : everyProject;
}

/** Sets a job's model. Without one, it is no longer set there. */
async function change(ctx: MutationCtx, place: Place, job: SettingJob, chosen: Chosen | undefined) {
  const { model } = (await inUseBy(ctx, place))[job];
  const models = { ...(await chosenIn(ctx, place)), [job]: chosen };
  if (place.project) await ctx.db.patch(place.project, { models });
  else await changeSettings(ctx, place.owner, { models });
  if ((await inUseBy(ctx, place))[job].model === model) return;
  await ctx.scheduler.runAfter(0, internal.jobs.retryWithNewModels, { owner: place.owner });
}

/** The model that does a job for a Project now, and with how much effort. */
export async function modelFor(ctx: QueryCtx, place: InProject, job: ModelRequest["job"]): Promise<Which> {
  const { tutoring, concept_map, reading } = await inUseBy(ctx, place);
  if (job === "concept_map") return whichOf(concept_map);
  if (job === "reading") return whichOf(reading);
  if (job === "tutoring" || job === "judging") return whichOf(tutoring);
  // Photos, and pages that the Learner has read again by the model for tutoring. With less, it put a mistake in a photo right and marked fewer of the signs it wasn't sure of.
  const reader = tutoring.readsImages ? tutoring : reading;
  return { model: reader.model, effort: levelOf(reader, "high") };
}

/** Whether a Project's tutor can be sent photos and pictures of pages. */
export async function tutorReadsImages(ctx: QueryCtx, place: InProject) {
  return (await inUseBy(ctx, place)).tutoring.readsImages;
}

function whichOf({ model, effort }: Chosen): Which {
  return { model, effort };
}

/** This level if the model has it. Otherwise none is asked for, and the model goes by its own default. */
function levelOf({ levels }: Pick<OfferedModel, "levels">, level: Chosen["effort"]) {
  return level && levels.includes(level) ? level : undefined;
}
