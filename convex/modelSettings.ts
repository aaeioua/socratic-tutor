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
import { FREE_MODELS, FREE_TUTOR_READS_IMAGES, isFree } from "./freeModels";
import { offeredModels } from "./model";
import type { ModelRequest, OfferedModel, Which } from "./model";
import { hasCredit, listedOnOpenRouter, NO_KEY, openRouterKey } from "./openRouter";
import { requireOwner, requireProject } from "./owner";
import { chosenModel, chosenModels, effortLevel, offeredModel, provider, which } from "./schema";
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

/** Claude's models that there are to choose from. None if this install has no Claude Code. */
export const offered = action({
  args: {},
  returns: v.array(offeredModel),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await offeredModels();
  },
});

/** The models that OpenRouter lists, with what it calls each. */
export const offeredOnOpenRouter = action({
  args: {},
  returns: v.array(offeredModel.extend({ name: v.string() })),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await listedOnOpenRouter();
  },
});

/** Has another model do a job, with the effort that the job starts at. It is an action, because only the provider knows its models. */
export const chooseModel = action({
  args: { project, job: settingJob, provider, model: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, job, provider, model }) => {
    const owner = await requireOwner(ctx);
    if (provider === "openrouter" && model === FREE_MODELS) {
      requireKey();
      await ctx.runMutation(internal.modelSettings.save, { owner, project, models: { [job]: freeFor(job) } });
      return null;
    }
    const found = (await offeredBy(provider)).find((one) => one.model === model);
    if (!found) throw new ConvexError({ code: "NOT_OFFERED", message: "This model isn't there to choose any more. Reload the page." });
    if (job === "reading" && !found.readsImages) {
      throw new ConvexError({ code: "NO_IMAGES", message: "This model can't read images, so it can't read pages." });
    }
    await ctx.runMutation(internal.modelSettings.save, { owner, project, models: { [job]: startingAt(job, found) } });
    return null;
  },
});

/** Has one provider do all three jobs, with the same Claude models whichever it is, or with free ones if the OpenRouter key can't pay. */
export const chooseProvider = action({
  args: { project, provider: v.union(v.literal("claude"), v.literal("openrouter")) },
  returns: v.null(),
  handler: async (ctx, { project, provider }) => {
    const owner = await requireOwner(ctx);
    const models = provider === "claude" ? await onClaude() : await onOpenRouter();
    await ctx.runMutation(internal.modelSettings.save, { owner, project, models });
    return null;
  },
});

async function onClaude() {
  if ((await offeredModels()).length > 0) return DEFAULTS;
  throw new ConvexError({ code: "NOT_OFFERED", message: "Claude Code isn't part of this install." });
}

/** The models that the app starts with, as OpenRouter has them. */
async function onOpenRouter(): Promise<Infer<typeof inUse>> {
  requireKey();
  if (!(await hasCredit())) return { tutoring: freeFor("tutoring"), concept_map: freeFor("concept_map"), reading: freeFor("reading") };
  const listed = await offeredBy("openrouter");
  const same = (job: SettingJob) => {
    // It writes claude-sonnet-5-6 as anthropic/claude-sonnet-5.6.
    const model = `anthropic/${DEFAULTS[job].model.replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;
    const found = listed.find((one) => one.model === model);
    if (found) return startingAt(job, found);
    throw new ConvexError({ code: "NOT_OFFERED", message: `OpenRouter doesn't list ${model} any more. Choose a model for each job instead.` });
  };
  return { tutoring: same("tutoring"), concept_map: same("concept_map"), reading: same("reading") };
}

async function offeredBy(provider: OfferedModel["provider"]): Promise<OfferedModel[]> {
  if (provider === undefined) return await offeredModels();
  requireKey();
  return (await listedOnOpenRouter()).map(({ name: _, ...model }) => model);
}

function requireKey() {
  if (!openRouterKey()) throw new ConvexError({ code: "NO_KEY", ...NO_KEY });
}

/** The free models for a job. They have no levels, because up to three with different ones may answer. */
function freeFor(job: SettingJob): Chosen {
  return { provider: "openrouter", model: FREE_MODELS, levels: [], readsImages: job === "reading" || FREE_TUTOR_READS_IMAGES };
}

/** A model that is newly chosen for a job. */
function startingAt(job: SettingJob, model: OfferedModel): Chosen {
  return { ...model, effort: levelOf(model, DEFAULTS[job].effort) };
}

export const save = internalMutation({
  // Those that change.
  args: { owner: v.string(), project, models: chosenModels },
  returns: v.null(),
  handler: async (ctx, { models, ...place }) => {
    await requirePlace(ctx, place);
    await change(ctx, place, models);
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
    await change(ctx, place, { [job]: { ...now[job], effort } });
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
    await change(ctx, place, { [job]: undefined });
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

/** Sets the model of each of these jobs. One that is undefined is no longer set there. */
async function change(ctx: MutationCtx, place: Place, changed: Infer<typeof chosenModels>) {
  const before = await inUseBy(ctx, place);
  const models = { ...(await chosenIn(ctx, place)), ...changed };
  if (place.project) await ctx.db.patch(place.project, { models });
  else await changeSettings(ctx, place.owner, { models });
  const now = await inUseBy(ctx, place);
  if (Object.values(changed).some((one) => one && isFree(one))) await ctx.scheduler.runAfter(0, internal.freeTraining.check, { owner: place.owner });
  const isSame = (job: SettingJob) => now[job].model === before[job].model && now[job].provider === before[job].provider;
  if (isSame("tutoring") && isSame("concept_map") && isSame("reading")) return;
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
  return { provider: reader.provider, model: reader.model, effort: levelOf(reader, "high") };
}

/** The model that is set for each job, for every Project and in each that has its own. */
export async function modelsInUse(ctx: QueryCtx, owner: string) {
  const projects = ctx.db.query("projects").withIndex("by_owner", (q) => q.eq("owner", owner));
  const found = Object.entries(await inUseBy(ctx, { owner }));
  for await (const { models = {} } of projects) found.push(...Object.entries(models));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- These are the keys of `inUse`.
  return found.map(([job, { provider, model }]) => ({ job: job as SettingJob, provider, model }));
}

/** Whether a Project's tutor can be sent photos and pictures of pages. */
export async function tutorReadsImages(ctx: QueryCtx, place: InProject) {
  return (await inUseBy(ctx, place)).tutoring.readsImages;
}

/** Who is asked for tutoring, and whether Claude does any of the three jobs. Of a Project that is gone, it says what holds for every one. */
export async function askedFor(ctx: QueryCtx, { owner, project }: Place) {
  const isThere = project && (await ctx.db.get(project))?.owner === owner;
  const { tutoring, concept_map, reading } = await inUseBy(ctx, { owner, project: isThere ? project : undefined });
  return { tutoring: whichOf(tutoring), usesClaude: [tutoring, concept_map, reading].some((one) => one.provider === undefined) };
}

function whichOf({ provider, model, effort }: Chosen): Which {
  return { provider, model, effort };
}

/** This level if the model has it. Otherwise none is asked for, and the model goes by its own default. */
function levelOf({ levels }: Pick<OfferedModel, "levels">, level: Chosen["effort"]) {
  return level && levels.includes(level) ? level : undefined;
}
