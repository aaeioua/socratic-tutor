/**
 * Whether the services that run free models may train on what the Learner sends. The app first asks a model with a
 * request that forbids it and has nothing of the Learner's in it. Only if that is refused is the Learner asked.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { candidatesFor, isFree } from "./freeModels";
import { resumeOn } from "./jobs";
import { countRequest } from "./model";
import type { Asker, ModelRequest, Problem } from "./model";
import { modelsInUse } from "./modelSettings";
import { refusesBan } from "./openRouter";
import { requireOwner } from "./owner";
import { training } from "./schema";
import { changeSettings, settingsOf } from "./settings";

type Training = Infer<typeof training>;
type Known = { model: string; training: Training }[];
/** Why some models didn't say whether they train. */
type Unsaid = { model: string; problem: Problem }[];

/** Models that one request can go to, and whether it may let them train. */
export type Route = { models: string[]; mayTrain: boolean };

const known = v.array(v.object({ model: v.string(), training }));

/** What is known of each free model that a job may be given to. Without `training`, it was too busy to say. */
export const get = query({
  args: {},
  returns: v.array(v.object({ model: v.string(), training: v.optional(training) })),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const before = await knownBy(ctx, owner);
    return (await freeInUse(ctx, owner)).map((model) => ({ model, training: trainingOf(before, model) }));
  },
});

/** Notes whether the Learner lets a model train on what it is sent, and has the work go on that waited for that. */
export const answer = mutation({
  args: { model: v.string(), mayTrain: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { model, mayTrain }) => {
    const owner = await requireOwner(ctx);
    const before = trainingOf(await knownBy(ctx, owner), model);
    if (before === undefined || before === "forbidden") {
      throw new ConvexError({ code: "NOT_ASKED", message: "There is nothing to answer about this model. Reload the page." });
    }
    await keep(ctx, owner, [{ model, training: mayTrain ? "allowed" : "refused" }]);
    if (mayTrain) {
      await resumeOn(ctx, owner, "openrouter", ({ ofKey, onlyFree }) => ofKey === true && !onlyFree);
      await ctx.scheduler.runAfter(0, internal.modelTests.repeatUnanswered, { owner });
    }
    return null;
  },
});

/** Finds out about the free models that were just chosen, so that the Learner is asked before they write anything. */
export const check = internalAction({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    await findOut({ ctx, owner }, await ctx.runQuery(internal.freeTraining.inUse, { owner }));
    return null;
  },
});

export const inUse = internalQuery({
  args: { owner: v.string() },
  returns: v.array(v.string()),
  handler: async (ctx, { owner }) => await freeInUse(ctx, owner),
});

export const listed = internalQuery({
  args: { owner: v.string() },
  returns: known,
  handler: async (ctx, { owner }) => await knownBy(ctx, owner),
});

export const note = internalMutation({
  args: { owner: v.string(), found: known },
  returns: v.null(),
  handler: async (ctx, { owner, found }) => {
    const before = await knownBy(ctx, owner);
    // The Learner may have answered meanwhile.
    await keep(ctx, owner, found.filter(({ model }) => trainingOf(before, model) === undefined));
    return null;
  },
});

/** Forgets what was known of these, because they don't take the ban any more. They are found out about anew. */
export const forget = internalMutation({
  args: { owner: v.string(), models: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { owner, models }) => {
    const freeTraining = (await knownBy(ctx, owner)).filter(({ model }) => !models.includes(model));
    await changeSettings(ctx, owner, { freeTraining });
    return null;
  },
});

/** Which models a request may go to, in order, or why it can't go to any. Nothing of the Learner's has been sent yet. */
export async function routesFor(asker: Asker, { model, job }: Pick<ModelRequest, "model" | "job">): Promise<Route[] | Problem> {
  const models = candidatesFor(model, job);
  const { found, unsaid } = await findOut(asker, models);
  const routes: Route[] = [];
  for (const one of models) {
    const training = trainingOf(found, one);
    if (training !== "forbidden" && training !== "allowed") continue;
    const mayTrain = training === "allowed";
    const last = routes.at(-1);
    if (last?.mayTrain === mayTrain) last.models.push(one);
    else routes.push({ models: [one], mayTrain });
  }
  return routes.length > 0 ? routes : whyNone(found, models, unsaid);
}

/** Those free models of a job that want to train and that the Learner hasn't answered about, after finding out about each. */
export async function unanswered(asker: Asker, { model, job }: Pick<ModelRequest, "model" | "job">) {
  const models = candidatesFor(model, job);
  const { found } = await findOut(asker, models);
  return models.filter((one) => trainingOf(found, one) === "asks");
}

/** Whether the Learner said no to every model that could answer. */
export async function refusesAll(ctx: QueryCtx, owner: string, { model, job }: Pick<ModelRequest, "model" | "job">) {
  const before = await knownBy(ctx, owner);
  return candidatesFor(model, job).every((one) => trainingOf(before, one) === "refused");
}

/** Those of a route that may still be asked, because the Learner may say no while others are. */
export async function stillIn({ ctx, owner }: Asker, { models, mayTrain }: Route): Promise<string[]> {
  if (!mayTrain) return models;
  const now: Known = await ctx.runQuery(internal.freeTraining.listed, { owner });
  return models.filter((model) => trainingOf(now, model) === "allowed");
}

/** Why none of these can be asked, as far as the Learner's answers go. */
export async function trainingProblem(ctx: QueryCtx, owner: string, { model, job }: Pick<ModelRequest, "model" | "job">) {
  const before = await knownBy(ctx, owner);
  const models = candidatesFor(model, job);
  const isNoneAllowed = models.every((one) => ["asks", "refused"].includes(trainingOf(before, one) ?? ""));
  return isNoneAllowed ? whyNone(before, models) : undefined;
}

function whyNone(found: Known, models: string[], unsaid: Unsaid = []): Problem {
  const states = new Set(models.map((model) => trainingOf(found, model)));
  const isList = models.length > 1;
  if (states.has("asks")) {
    const who = isList ? "The free models" : "This free model";
    return { message: `${who} may train on what you send, so nothing was sent. Say under Models if you allow that.`, ofKey: true, onlyModel: true };
  }
  const other = unsaid.find(({ problem }) => !isList || !problem.onlyModel);
  if (other) return other.problem;
  if (states.has(undefined)) return { message: isList ? "The free models are busy on OpenRouter." : "The model is busy on OpenRouter.", onlyModel: true };
  const who = isList ? "the free models train on what you send" : "this free model train on what you send";
  return { message: `You didn't let ${who}, so the app doesn't ask ${isList ? "them" : "it"}. Choose another model.`, ofKey: true, onlyModel: true };
}

/** What is known of these, after asking those of which nothing was. One that is busy has said nothing either way. */
async function findOut({ ctx, owner }: Asker, models: string[]): Promise<{ found: Known; unsaid: Unsaid }> {
  const before: Known = await ctx.runQuery(internal.freeTraining.listed, { owner });
  const unknown = models.filter((model) => trainingOf(before, model) === undefined);
  if (unknown.length === 0) return { found: before, unsaid: [] };
  const answers = await Promise.all(unknown.map(async (model) => ({ model, refusal: await refusesBan(model) })));
  // OpenRouter counts them too. They are for no Project, like the tests of a model.
  for (const { model, refusal } of answers) {
    if (!refusal) await countRequest({ ctx, owner, spentOn: {} }, { job: "tutoring", provider: "openrouter", model });
  }
  const said = answers.flatMap(({ model, refusal }): Known => {
    if (!refusal) return [{ model, training: "forbidden" }];
    return refusal.isOfTraining ? [{ model, training: "asks" }] : [];
  });
  const unsaid = answers.flatMap(({ model, refusal }) => (refusal && !refusal.isOfTraining ? [{ model, problem: refusal.problem }] : []));
  if (said.length === 0) return { found: before, unsaid };
  await ctx.runMutation(internal.freeTraining.note, { owner, found: said });
  return { found: await ctx.runQuery(internal.freeTraining.listed, { owner }), unsaid };
}

/** The free models that any job may be given to, in any Project. */
async function freeInUse(ctx: QueryCtx, owner: string) {
  const chosen = (await modelsInUse(ctx, owner)).filter(isFree);
  return [...new Set(chosen.flatMap(({ model, job }) => candidatesFor(model, job)))];
}

async function knownBy({ db }: QueryCtx, owner: string): Promise<Known> {
  return (await settingsOf(db, owner))?.freeTraining ?? [];
}

const trainingOf = (known: Known, model: string) => known.find((one) => one.model === model)?.training;

async function keep(ctx: MutationCtx, owner: string, found: Known) {
  const others = (await knownBy(ctx, owner)).filter(({ model }) => !trainingOf(found, model));
  await changeSettings(ctx, owner, { freeTraining: [...others, ...found] });
}
