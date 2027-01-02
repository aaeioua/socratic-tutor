/**
 * Which model does each of the three jobs, and with how much effort, for every Project and for one.
 * The finer jobs that a request can have follow these three.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { FREE_MODELS, FREE_TUTOR_READS_IMAGES, isFree } from "./freeModels";
import { DEFAULT_CONTEXT, LEAST_CONTEXT, offeredModels } from "./model";
import type { ModelRequest, OfferedModel, Which } from "./model";
import { listedOnOllama, NO_OLLAMA } from "./ollama";
import { hasCredit, listedOnOpenRouter, NO_KEY, openRouterKey } from "./openRouter";
import { requireOwner, requireProject } from "./owner";
import { chosenModel, chosenModels, effortLevel, offeredModel, price, provider, settingJob, which } from "./schema";
import type { NamedProvider } from "./schema";
import { changeSettings, settingsOf } from "./settings";

export type SettingJob = Infer<typeof settingJob>;
export type Chosen = Infer<typeof chosenModel>;

// Without one for reading, the app goes by the text in the file.
const inUse = v.object({ tutoring: chosenModel, concept_map: chosenModel, reading: v.union(chosenModel, v.null()) });

// Every Project, if none is given.
const project = v.optional(v.id("projects"));
export type Place = { owner: string; project?: Id<"projects"> };

const CLAUDE: Omit<OfferedModel, "model"> = { levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true };
// With less for reading, it got a table wrong and wrote remarks of its own into the page.
const STARTS_AT = { tutoring: "low", concept_map: "low", reading: "high" } as const;
export const DEFAULTS = {
  tutoring: { model: "claude-sonnet-5-6", effort: STARTS_AT.tutoring, ...CLAUDE },
  concept_map: { model: "claude-sonnet-5-6", effort: STARTS_AT.concept_map, ...CLAUDE },
  reading: { model: "claude-haiku-5-5", effort: STARTS_AT.reading, ...CLAUDE },
} satisfies Infer<typeof inUse>;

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

/** The models that are installed in the Learner's Ollama. Whatever waited for it goes on, because it is there. */
export const offeredOnOllama = action({
  args: {},
  returns: v.array(offeredModel),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const listed = await listedOnOllama(await requireAddress(ctx, owner));
    await ctx.runMutation(internal.ollamaAddress.isThere, { owner });
    return listed;
  },
});

/** Has another model do a job, with the effort that the job starts at. It is an action, because only the provider knows its models. */
export const chooseModel = action({
  args: { project, job: settingJob, provider, model: v.string() },
  returns: v.null(),
  handler: async (ctx, { project, job, provider, model }) => {
    const owner = await requireOwner(ctx);
    const chosen = await requireOffered(ctx, owner, job, { provider, model });
    await ctx.runMutation(internal.modelSettings.save, { owner, project, models: { [job]: chosen } });
    return null;
  },
});

/** A model for a job, with the effort that the job starts at, or a refusal if its provider doesn't have it for that. */
export async function requireOffered(ctx: ActionCtx, owner: string, job: SettingJob, { provider, model }: Pick<Which, "provider" | "model">): Promise<Chosen> {
  if (provider === "openrouter" && model === FREE_MODELS) {
    requireKey();
    return freeFor(job);
  }
  const found = (await offeredBy(ctx, owner, provider)).find((one) => one.model === model);
  if (!found) throw new ConvexError({ code: "NOT_OFFERED", message: "This model isn't there to choose any more. Reload the page." });
  if (job === "reading" && !found.readsImages) {
    throw new ConvexError({ code: "NO_IMAGES", message: "This model can't read images, so it can't read pages." });
  }
  return startingAt(job, found);
}

/** Has one provider do all three jobs, with the same Claude models whichever it is, or with free ones if the OpenRouter key can't pay. */
export const chooseProvider = action({
  args: { project, provider: v.union(v.literal("claude"), v.literal("openrouter")) },
  returns: v.null(),
  handler: async (ctx, { project, provider }) => {
    const owner = await requireOwner(ctx);
    const models = await modelsOn(ctx, owner, provider);
    await ctx.runMutation(internal.modelSettings.save, { owner, project, models });
    return null;
  },
});

/** What a provider does all three jobs with, until the Learner chooses otherwise. */
export async function modelsOn(ctx: ActionCtx, owner: string, provider: NamedProvider): Promise<Infer<typeof inUse>> {
  if (provider === "claude") return await onClaude();
  return provider === "openrouter" ? await onOpenRouter(ctx, owner) : await onOllama(ctx, owner);
}

/** The model that was installed last, because Ollama lists that first. One that holds less than any request is only taken if there is no other. */
async function onOllama(ctx: ActionCtx, owner: string): Promise<Infer<typeof inUse>> {
  const listed = await offeredBy(ctx, owner, "ollama");
  const roomy = listed.filter(({ context = Infinity }) => context >= LEAST_CONTEXT);
  const fit = roomy.length > 0 ? roomy : listed;
  const [first] = fit;
  if (!first) throw new ConvexError({ code: "NOT_OFFERED", message: "No model that can do a job is installed in Ollama." });
  const reader = fit.find(({ readsImages }) => readsImages);
  return { tutoring: startingAt("tutoring", first), concept_map: startingAt("concept_map", first), reading: reader ? startingAt("reading", reader) : null };
}

async function onClaude() {
  if ((await offeredModels()).length > 0) return DEFAULTS;
  throw new ConvexError({ code: "NOT_OFFERED", message: "Claude Code isn't part of this install." });
}

/** The models that the app starts with, as OpenRouter has them. */
async function onOpenRouter(ctx: ActionCtx, owner: string): Promise<Infer<typeof inUse>> {
  requireKey();
  if (!(await hasCredit())) return { tutoring: freeFor("tutoring"), concept_map: freeFor("concept_map"), reading: freeFor("reading") };
  const listed = await offeredBy(ctx, owner, "openrouter");
  const same = (job: SettingJob) => {
    const model = sameOnOpenRouter(job);
    const found = listed.find((one) => one.model === model);
    if (found) return startingAt(job, found);
    throw new ConvexError({ code: "NOT_OFFERED", message: `OpenRouter doesn't list ${model} any more. Choose a model for each job instead.` });
  };
  return { tutoring: same("tutoring"), concept_map: same("concept_map"), reading: same("reading") };
}

/** What OpenRouter calls the model that a job starts with. It writes claude-sonnet-5-6 as anthropic/claude-sonnet-5.6. */
export const sameOnOpenRouter = (job: SettingJob) => `anthropic/${DEFAULTS[job].model.replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;

export async function offeredBy(ctx: ActionCtx, owner: string, provider: OfferedModel["provider"]): Promise<OfferedModel[]> {
  if (provider === undefined) return await offeredModels();
  if (provider === "ollama") return await listedOnOllama(await requireAddress(ctx, owner));
  requireKey();
  return (await listedOnOpenRouter()).map(({ name: _, ...model }) => model);
}

function requireKey() {
  if (!openRouterKey()) throw new ConvexError({ code: "NO_KEY", ...NO_KEY });
}

async function requireAddress(ctx: ActionCtx, owner: string): Promise<string> {
  const address: string | null = await ctx.runQuery(internal.ollamaAddress.current, { owner });
  if (!address) throw new ConvexError({ code: "NO_ADDRESS", ...NO_OLLAMA });
  return address;
}

/** The free models for a job. They have no levels, because up to three with different ones may answer. */
export function freeFor(job: SettingJob): Chosen {
  return { provider: "openrouter", model: FREE_MODELS, levels: [], readsImages: job === "reading" || FREE_TUTOR_READS_IMAGES };
}

/** A model that is newly chosen for a job. */
function startingAt(job: SettingJob, model: OfferedModel): Chosen {
  return { ...model, effort: levelOf(model, STARTS_AT[job]) };
}

/** Has no model read pages, so that the app goes by the text in the file. */
export const readNoPages = mutation({
  args: { project },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    await change(ctx, place, { reading: null });
    return null;
  },
});

export const save = internalMutation({
  // Those that change.
  args: { owner: v.string(), project, models: chosenModels },
  returns: v.null(),
  handler: async (ctx, { models, ...place }) => {
    await requirePlace(ctx, place);
    await saveModels(ctx, place, models);
    return null;
  },
});

/** Sets these models, and has one that is new for tutoring tested. */
export async function saveModels(ctx: MutationCtx, place: Place, models: Infer<typeof chosenModels>) {
  await change(ctx, place, models);
  if (models.tutoring) await ctx.scheduler.runAfter(0, internal.modelTests.startShort, place);
}

/** Changes how much effort a job's model puts in, to a level that it has. */
export const chooseEffort = mutation({
  args: { project, job: settingJob, effort: effortLevel },
  returns: v.null(),
  handler: async (ctx, { project, job, effort }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    const now = await inUseBy(ctx, place);
    const chosen = now[job];
    if (!chosen?.levels.includes(effort)) {
      throw new ConvexError({ code: "NO_SUCH_LEVEL", message: "This model doesn't have that level of effort." });
    }
    await change(ctx, place, { [job]: { ...chosen, effort } });
    if (job === "tutoring") await ctx.scheduler.runAfter(0, internal.modelTests.startShort, place);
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

/** The model that reads the photos of a Project, or null if none that was chosen can. */
export const forPhotos = internalQuery({
  args: { owner: v.string(), project: v.id("projects") },
  returns: v.union(which, v.null()),
  handler: async (ctx, place) => {
    await requirePlace(ctx, place);
    return await modelFor(ctx, place, "photos");
  },
});

/** Looks up what the chosen models on OpenRouter cost now. The app does so when it starts, because prices change and a model chosen before the app kept them has none. */
export const lookAtPrices = internalAction({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    const listed = await listedOnOpenRouter().catch(() => undefined);
    // What was known stays until the next start.
    if (listed) await ctx.runMutation(internal.modelSettings.notePrices, { owner, prices: listed.flatMap(({ model, price }) => (price ? [{ model, price }] : [])) });
    return null;
  },
});

export const notePrices = internalMutation({
  args: { owner: v.string(), prices: v.array(v.object({ model: v.string(), price })) },
  returns: v.null(),
  handler: async (ctx, { owner, prices }) => {
    const priced = <One extends Chosen | null | undefined>(one: One): One =>
      one?.provider === "openrouter" ? { ...one, price: prices.find(({ model }) => model === one.model)?.price } : one;
    const pricedAll = ({ tutoring, concept_map, reading }: Infer<typeof chosenModels>) => ({ tutoring: priced(tutoring), concept_map: priced(concept_map), reading: priced(reading) });
    const settings = await settingsOf(ctx.db, owner);
    if (settings?.models) await changeSettings(ctx, owner, { models: pricedAll(settings.models) });
    for await (const { _id, models } of ctx.db.query("projects").withIndex("by_owner", (q) => q.eq("owner", owner))) {
      if (models) await ctx.db.patch(_id, { models: pricedAll(models) });
    }
    return null;
  },
});

export async function requirePlace(ctx: QueryCtx, { owner, project }: Place) {
  if (project) await requireProject(ctx, owner, project);
}

/** The models that were chosen for one Project, or for every Project. */
export async function chosenIn({ db }: QueryCtx, { owner, project }: Place): Promise<Infer<typeof chosenModels>> {
  return (project ? await db.get(project) : await settingsOf(db, owner))?.models ?? {};
}

/** The jobs that go on with another model there since theirs couldn't answer. */
export async function switchedIn({ db }: QueryCtx, { owner, project }: Place) {
  return (project ? await db.get(project) : await settingsOf(db, owner))?.switched ?? [];
}

export async function inUseBy(ctx: QueryCtx, { owner, project }: Place): Promise<Infer<typeof inUse>> {
  const everyProject = { ...DEFAULTS, ...(await chosenIn(ctx, { owner })) };
  return project ? { ...everyProject, ...(await chosenIn(ctx, { owner, project })) } : everyProject;
}

/** Sets the model of each of these jobs. One that is undefined is no longer set there. */
export async function change(ctx: MutationCtx, place: Place, changed: Infer<typeof chosenModels>) {
  const before = await inUseBy(ctx, place);
  const models = { ...(await chosenIn(ctx, place)), ...changed };
  const switched = (await switchedIn(ctx, place)).filter(({ job }) => !(job in changed));
  if (place.project) await ctx.db.patch(place.project, { models, switched });
  else await changeSettings(ctx, place.owner, { models, switched });
  const now = await inUseBy(ctx, place);
  if (Object.values(changed).some((one) => one && isFree(one))) await ctx.scheduler.runAfter(0, internal.freeTraining.check, { owner: place.owner });
  const isSame = (job: SettingJob) => now[job]?.model === before[job]?.model && now[job]?.provider === before[job]?.provider;
  if (isSame("tutoring") && isSame("concept_map") && isSame("reading")) return;
  await ctx.scheduler.runAfter(0, internal.jobs.retryWithNewModels, { owner: place.owner });
}

/**
 * The model that does a job for a Project now, and with how much effort. There is none for reading if the Learner wants
 * none, or if none of those that they chose reads images.
 */
export async function modelFor(ctx: QueryCtx, place: Place, job: "tutoring" | "judging" | "concept_map"): Promise<Which>;
export async function modelFor(ctx: QueryCtx, place: Place, job: ModelRequest["job"]): Promise<Which | null>;
export async function modelFor(ctx: QueryCtx, place: Place, job: ModelRequest["job"]): Promise<Which | null> {
  return (await pricedModelFor(ctx, place, job))?.which ?? null;
}

/** The same, with what it is listed to cost if that is known. */
export async function pricedModelFor(ctx: QueryCtx, place: Place, job: ModelRequest["job"]) {
  const chosen = chosenFor(await inUseBy(ctx, place), job);
  const own = (await settingsOf(ctx.db, place.owner))?.ollama?.context;
  return chosen && { which: whichOf(chosen, own), price: chosen.price };
}

function chosenFor({ tutoring, concept_map, reading }: Infer<typeof inUse>, job: ModelRequest["job"]): Chosen | null {
  if (job === "concept_map") return concept_map;
  if (job === "reading") return reading;
  if (job === "tutoring" || job === "judging") return tutoring;
  // Photos, and pages that the Learner has read again by the model for tutoring. With less, it put a mistake in a photo right and marked fewer of the signs it wasn't sure of.
  const reader = tutoring.readsImages ? tutoring : reading;
  return reader && { ...reader, effort: levelOf(reader, "high") };
}

/** Refuses if no model would read a Project's pages. `stronger` asks for the one for tutoring. */
export async function requireReader(ctx: QueryCtx, place: Place, stronger: boolean) {
  if (await modelFor(ctx, place, stronger ? "careful_reading" : "reading")) return;
  throw new ConvexError({ code: "NO_READER", message: "No model is set for reading pages. Choose one in Settings, under Models." });
}

/** The model that is set for each job, for every Project and in each that has its own. */
export async function modelsInUse(ctx: QueryCtx, owner: string) {
  const projects = ctx.db.query("projects").withIndex("by_owner", (q) => q.eq("owner", owner));
  const found = Object.entries(await inUseBy(ctx, { owner }));
  for await (const { models = {} } of projects) found.push(...Object.entries(models));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- These are the keys of `inUse`.
  return found.flatMap(([job, one]) => (one ? [{ job: job as SettingJob, provider: one.provider, model: one.model }] : []));
}

/** Whether a Project's tutor can be sent photos and pictures of pages. */
export async function tutorReadsImages(ctx: QueryCtx, place: Place) {
  return (await inUseBy(ctx, place)).tutoring.readsImages;
}

/** Who is asked for tutoring, and whether Claude does any of the three jobs. Of a Project that is gone, it says what holds for every one. */
export async function askedFor(ctx: QueryCtx, { owner, project }: Place) {
  const isThere = project && (await ctx.db.get(project))?.owner === owner;
  const { tutoring, concept_map, reading } = await inUseBy(ctx, { owner, project: isThere ? project : undefined });
  return { tutoring: { provider: tutoring.provider, model: tutoring.model }, usesClaude: [tutoring, concept_map, reading].some((one) => one && one.provider === undefined) };
}

/** What to ask for. A model in Ollama gets as much context as the Learner set, if it takes that much. One on OpenRouter has what it has. */
function whichOf({ provider, model, effort, context: most }: Chosen, own = DEFAULT_CONTEXT): Which {
  return { provider, model, effort, context: provider === "ollama" ? Math.min(own, most ?? Infinity) : most };
}

/** This level if the model has it. Otherwise none is asked for, and the model goes by its own default. */
function levelOf({ levels }: Pick<OfferedModel, "levels">, level: Chosen["effort"]) {
  return level && levels.includes(level) ? level : undefined;
}
