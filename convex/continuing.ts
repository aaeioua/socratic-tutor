/**
 * Going on with another model that the Learner has set up, when the one for a job can't answer. Only a press does that.
 * It changes the job's setting, so that the next message doesn't need another press.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { allowancesOf, usedUpNow } from "./extraUsage";
import type { UsedAllowance } from "./extraUsage";
import { FREE_MODELS, freeLeft, isFree } from "./freeModels";
import { refusesAll, routesFor, unanswered } from "./freeTraining";
import { sendKept } from "./messages";
import { currentAccess, hasClaude } from "./model";
import { change, chosenIn, DEFAULTS, freeFor, inUseBy, modelsInUse, offeredBy, requireOffered, requirePlace, sameOnOpenRouter, switchedIn } from "./modelSettings";
import type { Chosen, Place, SettingJob } from "./modelSettings";
import { ollamaAddressFor } from "./ollama";
import { checkKey, hasCredit, openRouterKey } from "./openRouter";
import { requireOwner } from "./owner";
import { chosenModel, provider, settingJob, usedAllowance } from "./schema";
import { changeSettings, settingsOf } from "./settings";

// One in Ollama with less has no room for the tutor's instructions and a few pages.
const LEAST_CONTEXT = 8192;

const named = v.object({ provider, model: v.string() });
type Named = Infer<typeof named>;

/** What the alternatives depend on that is known without asking a provider. */
const situation = v.object({
  now: v.union(named, v.null()),
  // What does the same job in other places, and then what does any.
  inUse: v.array(named),
  usedUp: v.array(usedAllowance),
  ollamaIsKnown: v.boolean(),
  // The free models for this job that the Learner lets none of answer, because they train.
  refusesFree: v.array(v.string()),
});

/** One model of each other provider that is set up and can answer, as far as can be told without a request to the model. */
export const alternatives = action({
  args: {
    project: v.id("projects"),
    job: settingJob,
    // The model for tutoring reads some pages again.
    mustReadImages: v.optional(v.boolean()),
  },
  returns: v.array(
    named.extend({
      // It costs money, and the one that couldn't answer doesn't.
      costsMore: v.boolean(),
    }),
  ),
  handler: async (ctx, { project, job, mustReadImages = job === "reading" }): Promise<(Named & { costsMore: boolean })[]> => {
    const owner = await requireOwner(ctx);
    const known: Infer<typeof situation> = await ctx.runQuery(internal.continuing.known, { owner, project, job });
    const { now, usedUp } = known;
    if (!now) return [];
    const others = ([undefined, "openrouter", "ollama"] as const).filter((one) => one !== now.provider);
    // A provider that can't be reached can't answer either.
    const found = await Promise.all(others.map((one) => LOOKS[one ?? "claude"](ctx, owner, { job, mustReadImages }, known).catch(() => undefined)));
    return found.flatMap((one) => (one ? [{ ...one, costsMore: costs(one, usedUp) && !costs(now, usedUp) }] : []));
  },
});

/** Whether a request to this model is paid for each time. */
function costs(which: Named, usedUp: UsedAllowance[]) {
  if (which.provider === "openrouter") return !isFree(which);
  return which.provider === undefined && allowancesOf(usedUp, which.model).some(({ extra }) => extra === "allowed");
}

/** What the model is for. */
type Need = { job: SettingJob; mustReadImages: boolean };

type Look = (ctx: ActionCtx, owner: string, need: Need, known: Infer<typeof situation>) => Promise<Named | undefined>;

const LOOKS: Record<"claude" | "openrouter" | "ollama", Look> = {
  claude: async (ctx, owner, need, { inUse, usedUp }) => {
    const [access, listed] = await Promise.all([currentAccess(), offeredBy(ctx, owner, undefined)]);
    if (access && "problem" in access) return undefined;
    const canAnswer = ({ model }: Named) => allowancesOf(usedUp, model).every(({ extra }) => extra === "allowed");
    return firstOf([...inUse, DEFAULTS[need.job]], need, undefined, listed, canAnswer);
  },

  openrouter: async (ctx, owner, need, { inUse, refusesFree }) => {
    const key = openRouterKey();
    if (!key) return undefined;
    const [{ found: { cap, free } }, isPaid, listed] = await Promise.all([checkKey(key), hasCredit(), offeredBy(ctx, owner, "openrouter")]);
    const now = Date.now();
    const canPay = isPaid && !(cap && cap.left <= 0 && !(cap.resetsAt !== undefined && cap.resetsAt <= now));
    const hasFree = !free || freeLeft(free, now) > 0;
    const canAnswer = (one: Named) => (isFree(one) ? hasFree && !refusesFree.includes(one.model) : canPay);
    const freeOnes = freeFor(need.job);
    return firstOf([...inUse, { provider: "openrouter", model: sameOnOpenRouter(need.job) }, freeOnes], need, "openrouter", [...listed, freeOnes], canAnswer);
  },

  ollama: async (ctx, owner, need, { inUse, ollamaIsKnown }) => {
    if (!ollamaIsKnown) return undefined;
    const listed = (await offeredBy(ctx, owner, "ollama")).filter(({ context = Infinity }) => context >= LEAST_CONTEXT);
    return firstOf([...inUse, ...listed], need, "ollama", listed, () => true);
  },
};

/** The first of these models that this provider has now, that can do the job and can answer. */
function firstOf(wanted: Named[], { mustReadImages }: Need, provider: Named["provider"], listed: (Named & { readsImages: boolean })[], canAnswer: (one: Named) => boolean): Named | undefined {
  const fit = new Set(listed.filter(({ readsImages }) => !mustReadImages || readsImages).map(({ model }) => model));
  const found = wanted.find((one) => one.provider === provider && fit.has(one.model) && canAnswer(one));
  return found && { provider, model: found.model };
}

export const known = internalQuery({
  args: { owner: v.string(), project: v.id("projects"), job: settingJob },
  returns: situation,
  handler: async (ctx, { owner, project, job }) => {
    await requirePlace(ctx, { owner, project });
    const now = (await inUseBy(ctx, { owner, project }))[job];
    const all = await modelsInUse(ctx, owner);
    // A model that only reads pages is no tutor, so one of another job counts only in Ollama, which has no usual model.
    const inUse = [...all.filter((one) => one.job === job), ...all.filter((one) => one.provider === "ollama")].map(nameOnly);
    const freeOnes = [FREE_MODELS, ...inUse.filter(isFree).map(({ model }) => model)];
    const refuses = await Promise.all(freeOnes.map((model) => refusesAll(ctx, owner, { model, job })));
    return {
      now: now && nameOnly(now),
      inUse,
      usedUp: await usedUpNow(ctx, owner),
      ollamaIsKnown: ollamaAddressFor(await settingsOf(ctx.db, owner)) !== undefined,
      refusesFree: freeOnes.filter((_, i) => refuses[i]),
    };
  },
});

const nameOnly = ({ provider, model }: Named): Named => ({ provider, model });

const waiting = v.object({ message: v.id("messages"), text: v.string() });

/**
 * Has a job go on with this model: in the Project if it has a model of its own for that, and otherwise everywhere. Sends
 * the message that waits, or has the work go on that does. If a free model wants to train on what it is sent and the
 * Learner hasn't said if it may, nothing happens and those are returned.
 */
export const goOn = action({
  args: { project: v.id("projects"), job: settingJob, provider, model: v.string(), waiting: v.optional(waiting) },
  returns: v.object({ asks: v.array(v.string()) }),
  handler: async (ctx, { project, job, provider, model, waiting }): Promise<{ asks: string[] }> => {
    const owner = await requireOwner(ctx);
    const chosen = await requireOffered(ctx, owner, job, { provider, model });
    if (isFree(chosen)) {
      const asks = await unanswered({ ctx, owner }, { model, job });
      if (asks.length > 0) return { asks };
      const routes = await routesFor({ ctx, owner }, { model, job });
      if (!Array.isArray(routes)) throw new ConvexError({ code: "CANT_ANSWER", message: routes.message });
    }
    await ctx.runMutation(internal.continuing.switchAndSend, { owner, project, job, chosen, waiting });
    return { asks: [] };
  },
});

/** Both or neither: if the message can't be sent, the setting stays. */
export const switchAndSend = internalMutation({
  args: { owner: v.string(), project: v.id("projects"), job: settingJob, chosen: chosenModel, waiting: v.optional(waiting) },
  returns: v.null(),
  handler: async (ctx, { owner, project, job, chosen, waiting }) => {
    const ofProject = { owner, project };
    await requirePlace(ctx, ofProject);
    const isOwn = (await chosenIn(ctx, ofProject))[job] !== undefined;
    await switchTo(ctx, isOwn ? ofProject : { owner }, job, chosen);
    if (waiting) await sendKept(ctx, owner, waiting);
    return null;
  },
});

async function switchTo(ctx: MutationCtx, place: Place, job: SettingJob, chosen: Chosen) {
  const earlier = (await switchedIn(ctx, place)).find((one) => one.job === job);
  // After several presses the way back is to the model that the Learner chose, not to another that couldn't answer.
  const from = earlier ? earlier.from : ((await chosenIn(ctx, place))[job] ?? undefined);
  const first = from ?? DEFAULTS[job];
  if (first.provider === chosen.provider && first.model === chosen.model) return await change(ctx, place, { [job]: from });
  await change(ctx, place, { [job]: chosen });
  await saveSwitched(ctx, place, [...(await switchedIn(ctx, place)), { job, from }]);
}

async function saveSwitched(ctx: MutationCtx, { owner, project }: Place, switched: Awaited<ReturnType<typeof switchedIn>>) {
  if (project) await ctx.db.patch(project, { switched });
  else await changeSettings(ctx, owner, { switched });
}

const place = { project: v.optional(v.id("projects")), job: settingJob };

/** The jobs that go on with another model since a press, in a Project and everywhere, until the Learner has changed them back or put the note away. */
export const changes = query({
  args: { project: v.optional(v.id("projects")) },
  returns: v.array(
    v.object({
      // It is that Project's own setting.
      ...place,
      from: named,
      to: named,
    }),
  ),
  handler: async (ctx, { project }) => {
    const owner = await requireOwner(ctx);
    const isThere = project && (await ctx.db.get(project))?.owner === owner;
    return [...(isThere ? await changesIn(ctx, { owner, project }) : []), ...(await changesIn(ctx, { owner }))];
  },
});

async function changesIn(ctx: QueryCtx, place: Place) {
  const inUse = await inUseBy(ctx, place);
  return (await switchedIn(ctx, place)).flatMap(({ job, from = DEFAULTS[job] }) => {
    const to = inUse[job];
    // There is no way back to Claude in an install without it.
    const canGoBack = from.provider !== undefined || hasClaude();
    return to && canGoBack ? [{ project: place.project, job, from: nameOnly(from), to: nameOnly(to) }] : [];
  });
}

/** Gives a job back the model and effort that it had before the press. */
export const changeBack = mutation({
  args: place,
  returns: v.null(),
  handler: async (ctx, { project, job }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    const switched = (await switchedIn(ctx, place)).find((one) => one.job === job);
    if (!switched) throw new ConvexError({ code: "NOT_CHANGED", message: "This model has been changed since. Choose one in Settings, under Models." });
    await change(ctx, place, { [job]: switched.from });
    return null;
  },
});

/** Keeps the new model and puts the note away. */
export const keep = mutation({
  args: place,
  returns: v.null(),
  handler: async (ctx, { project, job }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    await saveSwitched(ctx, place, (await switchedIn(ctx, place)).filter((one) => one.job !== job));
    return null;
  },
});
