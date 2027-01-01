/** What the app asks OpenRouter besides its models' answers, which are in openRouterModel.ts. */
import type { Infer } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { fieldsOf, isRecord, timeIn } from "./checks";
import type { ModelRequest, OfferedModel, Problem, Which } from "./model";
import { refusalIn } from "./openRouterProblems";
import type { Refusal } from "./openRouterProblems";
import { cap, effortLevel } from "./schema";
import type { freeDay, keyFound, keyUse } from "./schema";
import { candidatesFor, hasFreeRoom, isFree, isFreeOne, nextDay, whyFreeKept } from "./freeModels";
import { isNearCap, whyKept } from "./spendingLimit";

const LONGEST_LOOK_MS = 15_000;
// OpenRouter needs a while to count what a reply cost.
export const COUNTED_AFTER_MS = 5000;
// The reply waits for it, so it isn't waited for long.
const LONGEST_NAME_MS = 5000;
// While more than enough is left, work in the background goes by what was seen this long ago.
const LOOK_AGAIN_MS = 60_000;

export const NO_KEY: Problem = { message: "The app has no OpenRouter key. Enter one in Settings, under Models.", ofKey: true };

/** Where OpenRouter is. Only the browser tests set another address. */
export const openRouterUrl = () => process.env.OPENROUTER_URL ?? "https://openrouter.ai/api/v1";

/** The Learner's key. It never goes into a table, a log line or an error. */
export const openRouterKey = () => process.env.OPENROUTER_API_KEY;

type Found = Infer<typeof keyFound>;
type Checked = { found: Found; use?: Infer<typeof keyUse> };

/** Asks OpenRouter about a key. Returns what its spending limit is and how much it was used, or refuses it with the reason. */
export async function checkKey(key: string): Promise<Checked> {
  // So it can't break out of the header that it goes in, or the file that sets it.
  if (!/^sk-or-[\w-]{10,200}$/.test(key)) throw refused("This isn't an OpenRouter key. One begins with “sk-or-”.");
  const response = await look("/key", { headers: { Authorization: `Bearer ${key}` } });
  if (response.status === 401 || response.status === 403) {
    throw refused("OpenRouter doesn't know this key. It may have been deleted or switched off, or not copied as a whole.");
  }
  if (!response.ok) throw notReached();
  const data = dataIn(await response.json());
  const { limit, limit_remaining: left, limit_reset: period, budgets, is_management_key: managesKeys } = data;
  if (managesKeys === true) throw refused("This key only manages other keys. Make one for asking models.");
  const free = freeIn(data.free_model_daily_requests);
  const use = typeof data.usage_monthly === "number" ? { keyMark: markOf(key), thisMonth: data.usage_monthly } : undefined;
  if (typeof limit !== "number") return { found: { hasCap: false, free }, use };
  // OpenRouter has other limits too, such as that of a whole workspace.
  const ofKey = Array.isArray(budgets) ? budgets.filter(isRecord).find(({ scope }) => scope === "key_limit") : undefined;
  const cap = typeof left === "number" ? { limit, left, period: PERIODS.find((one) => one === period), resetsAt: timeIn(ofKey?.resets_at) } : undefined;
  return { found: { hasCap: true, free, cap }, use };
}

/**
 * What tells one of the Learner's few keys from another, where the key itself mustn't be kept. These 32 bits are far too
 * few to find a key from.
 */
export function markOf(key: string) {
  let mark = 0x81_1c_9d_c5;
  for (let i = 0; i < key.length; i++) mark = Math.imul(mark ^ key.charCodeAt(i), 0x01_00_01_93);
  return (mark >>> 0).toString(16);
}

/** What an answer was charged, in dollars, if OpenRouter can say. `generation` is its ID there. */
export async function chargeOf(generation: string): Promise<number | undefined> {
  const key = openRouterKey();
  if (!key) return undefined;
  try {
    const response = await look(`/generation?id=${encodeURIComponent(generation)}`, { headers: { Authorization: `Bearer ${key}` } });
    const { usage } = response.ok ? dataIn(await response.json()) : {};
    return typeof usage === "number" ? usage : undefined;
  } catch {
    return undefined;
  }
}

function freeIn(said: unknown): Infer<typeof freeDay> | undefined {
  const { remaining: left, limit } = recordIn(said);
  return typeof left === "number" && typeof limit === "number" ? { left, limit, resetsAt: nextDay(Date.now()) } : undefined;
}

const PERIODS = cap.fields.period.members.map(({ value }) => value);

/** Looks up how much of the key's spending limit and of today's free requests is left, and notes it. Fails like `checkKey`. */
export async function lookAtKey(ctx: ActionCtx, owner: string): Promise<Found | undefined> {
  const key = openRouterKey();
  if (!key) return undefined;
  const { found, use } = await checkKey(key);
  await ctx.runMutation(internal.openRouterKey.noteLook, { owner, found, use });
  return found;
}

/**
 * Why work in the background should leave what is left to tutoring, if it should: of the key's spending limit, or of
 * today's free requests if it asks a free model. `underWay` is how many others ask one now.
 */
export async function keptForTutoring(ctx: ActionCtx, owner: string, { job, ...which }: Which & Pick<ModelRequest, "job">, underWay: number): Promise<Problem | undefined> {
  const noted: (Found & { lookedAt?: number }) | null = await ctx.runQuery(internal.openRouterKey.noted, { owner });
  if (isFree(which)) {
    // Each time, because there are so few that a minute's work could take the last of them.
    const { free } = (await lookAtKey(ctx, owner).catch(() => noted)) ?? {};
    // A model of which it isn't known whether it trains is asked that first, which takes a request too.
    const known = await ctx.runQuery(internal.freeTraining.listed, { owner });
    const unknown = candidatesFor(which.model, job).filter((one) => !known.some(({ model }) => model === one)).length;
    return free && !hasFreeRoom(free, Date.now(), unknown + underWay * (1 + unknown)) ? whyFreeKept(free) : undefined;
  }
  if (!noted?.hasCap) return undefined;
  const { cap: before, lookedAt = 0 } = noted;
  const now = Date.now();
  if (before && !isNearCap(before, now) && now - lookedAt < LOOK_AGAIN_MS) return undefined;
  // If OpenRouter can't say, what was seen last counts. If the key is at fault, the request itself will tell.
  const { cap } = (await lookAtKey(ctx, owner).catch(() => noted)) ?? {};
  return cap && isNearCap(cap, now) ? whyKept(cap) : undefined;
}

const refused = (message: string) => new ConvexError({ code: "KEY_REFUSED", message });
const notReached = () => new ConvexError({ code: "NOT_REACHED", message: "The app couldn't reach OpenRouter. Try again." });

/** Whether the key's account can pay for a model. If OpenRouter doesn't tell this key, it is taken to. */
export async function hasCredit() {
  const headers = { Authorization: `Bearer ${openRouterKey()}` };
  const response = await look("/key", { headers });
  if (!response.ok) throw notReached();
  // Nothing was ever bought.
  if (dataIn(await response.json()).is_free_tier === true) return false;
  const credits = await look("/credits", { headers });
  if (!credits.ok) return true;
  const { total_credits: bought, total_usage: used } = dataIn(await credits.json());
  return !(typeof bought === "number" && typeof used === "number" && bought <= used);
}

/** Sends a model a request that forbids training and has nothing of the Learner's in it. Returns why it isn't taken, if it isn't. */
export async function refusesBan(model: string): Promise<Refusal | undefined> {
  const apiKey = openRouterKey();
  if (!apiKey) return { problem: NO_KEY };
  const body = { model, provider: { data_collection: "deny" }, stream: true, max_tokens: 16, messages: [{ role: "user", content: "Say hello." }] };
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  try {
    const response = await look("/chat/completions", { method: "POST", headers, body: JSON.stringify(body) });
    if (response.ok) {
      // That it answers is enough.
      await response.body?.cancel();
      return undefined;
    }
    const { error } = fieldsOf(await response.json());
    return refusalIn({ statusCode: response.status, message: recordIn(error).message, data: error, responseHeaders: Object.fromEntries(response.headers) }, apiKey);
  } catch {
    return { problem: { message: "The app couldn't reach OpenRouter.", onlyModel: true } };
  }
}

/** The models that can be chosen, with what OpenRouter calls each. */
export async function listedOnOpenRouter(): Promise<(OfferedModel & { name: string })[]> {
  const response = await look("/models");
  if (!response.ok) throw notReached();
  const { data } = fieldsOf(await response.json());
  return Array.isArray(data) ? data.filter(isRecord).flatMap(asOffered) : [];
}

const LEVELS: string[] = effortLevel.members.map(({ value }) => value);
const isLevel = (level: unknown): level is Infer<typeof effortLevel> => typeof level === "string" && LEVELS.includes(level);

/** What the app needs to know of a model in the list, or nothing if it is none that can do a job. */
function asOffered({ id, name, pricing, architecture, endpoints, reasoning, context_length: context }: Record<string, unknown>) {
  const [listed, made, thinks] = [recordIn(pricing), recordIn(architecture), recordIn(reasoning)];
  if (typeof id !== "string") return [];
  // One that begins like this only leads to the newest of a family, so what it means changes.
  if (id.startsWith("~")) return [];
  // Some are only free for now, and those that choose a model by themselves have a price below 0.
  if (!isFreeOne(id) && !(Number(listed.prompt) > 0 || Number(listed.completion) > 0)) return [];
  // Some only take work that is done within a day.
  if (!includes(endpoints, "/api/v1/chat/completions") || !includes(made.output_modalities, "text")) return [];
  const price = { input: Number(listed.prompt), output: Number(listed.completion) };
  const reported = Array.isArray(thinks.supported_efforts) ? thinks.supported_efforts.filter(isLevel) : [];
  return [
    {
      provider: "openrouter" as const,
      model: id,
      name: typeof name === "string" ? name : id,
      // From the least to the most, as Claude Code has them.
      levels: reported.toSorted((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b)),
      readsImages: includes(made.input_modalities, "image"),
      ...(typeof context === "number" && { context }),
      ...(!isFreeOne(id) && price.input >= 0 && price.output >= 0 && { price }),
    },
  ];
}

const includes = (list: unknown, one: string) => Array.isArray(list) && list.includes(one);

/**
 * The name with a date that OpenRouter has for the version of a model that answers now. The answer itself doesn't
 * have it. The free and the paid version of a model have the same, so they count as one judge.
 */
export async function datedName(model: string) {
  try {
    // With what comes after the colon, because some are there only as free ones.
    const response = await look(`/model/${model}`, { signal: AbortSignal.timeout(LONGEST_NAME_MS) });
    const { canonical_slug: dated } = dataIn(await response.json());
    if (typeof dated === "string") return dated;
  } catch {
    // The reply matters more than its exact name.
  }
  return model.replace(/:[^:/]*$/, "");
}

async function look(path: string, init?: RequestInit) {
  try {
    return await fetch(`${openRouterUrl()}${path}`, { signal: AbortSignal.timeout(LONGEST_LOOK_MS), ...init });
  } catch {
    throw notReached();
  }
}

/** What an answer holds. It is empty if that is an error. */
function dataIn(answer: unknown) {
  return recordIn(fieldsOf(answer).data);
}

const recordIn = (value: unknown) => (isRecord(value) ? value : {});
