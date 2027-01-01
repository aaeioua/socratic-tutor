/** What the app asks OpenRouter besides its models' answers, which are in openRouterModel.ts. */
import type { Infer } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { fieldsOf, isRecord, timeIn } from "./checks";
import type { OfferedModel, Problem } from "./model";
import { cap, effortLevel } from "./schema";
import type { keyFound } from "./schema";
import { isNearCap, whyKept } from "./spendingLimit";
import type { Cap } from "./spendingLimit";

const LONGEST_LOOK_MS = 15_000;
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

/** Asks OpenRouter about a key. Returns what its spending limit is, or refuses it with the reason. */
export async function checkKey(key: string): Promise<Found> {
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
  if (typeof limit !== "number") return { hasCap: false };
  // OpenRouter has other limits too, such as that of a whole workspace.
  const ofKey = Array.isArray(budgets) ? budgets.filter(isRecord).find(({ scope }) => scope === "key_limit") : undefined;
  return {
    hasCap: true,
    cap: typeof left === "number" ? { limit, left, period: PERIODS.find((one) => one === period), resetsAt: timeIn(ofKey?.resets_at) } : undefined,
  };
}

const PERIODS = cap.fields.period.members.map(({ value }) => value);

/** Looks up how much of the key's spending limit is left, and notes it. Fails like `checkKey`. */
export async function lookAtKey(ctx: ActionCtx, owner: string): Promise<Cap | undefined> {
  const key = openRouterKey();
  if (!key) return undefined;
  const found = await checkKey(key);
  await ctx.runMutation(internal.openRouterKey.noteLook, { owner, ...found });
  return found.cap;
}

/** Why work in the background should leave what is left of the key's spending limit to tutoring, if it should. */
export async function keptForTutoring(ctx: ActionCtx, owner: string): Promise<Problem | undefined> {
  const noted: (Found & { lookedAt?: number }) | null = await ctx.runQuery(internal.openRouterKey.noted, { owner });
  if (!noted?.hasCap) return undefined;
  const { cap: before, lookedAt = 0 } = noted;
  const now = Date.now();
  if (before && !isNearCap(before, now) && now - lookedAt < LOOK_AGAIN_MS) return undefined;
  // If OpenRouter can't say, what was seen last counts. If the key is at fault, the request itself will tell.
  const cap = await lookAtKey(ctx, owner).catch(() => before);
  return cap && isNearCap(cap, now) ? whyKept(cap) : undefined;
}

const refused = (message: string) => new ConvexError({ code: "KEY_REFUSED", message });
const notReached = () => new ConvexError({ code: "NOT_REACHED", message: "The app couldn't reach OpenRouter. Try again." });

/** The paid models that can be chosen, with what OpenRouter calls each. */
export async function listedOnOpenRouter(): Promise<(OfferedModel & { name: string })[]> {
  const response = await look("/models");
  if (!response.ok) throw notReached();
  const { data } = fieldsOf(await response.json());
  return Array.isArray(data) ? data.filter(isRecord).flatMap(asOffered) : [];
}

const LEVELS: string[] = effortLevel.members.map(({ value }) => value);
const isLevel = (level: unknown): level is Infer<typeof effortLevel> => typeof level === "string" && LEVELS.includes(level);

/** What the app needs to know of a model in the list, or nothing if it is none that can do a job. */
function asOffered({ id, name, pricing, architecture, endpoints, reasoning }: Record<string, unknown>) {
  const [price, made, thinks] = [recordIn(pricing), recordIn(architecture), recordIn(reasoning)];
  if (typeof id !== "string") return [];
  // One that begins like this only leads to the newest of a family, so what it means changes.
  if (id.startsWith("~")) return [];
  // Free ones cost nothing, and those that choose a model by themselves have a price below 0.
  if (!(Number(price.prompt) > 0 || Number(price.completion) > 0)) return [];
  // Some only take work that is done within a day.
  if (!includes(endpoints, "/api/v1/chat/completions") || !includes(made.output_modalities, "text")) return [];
  const reported = Array.isArray(thinks.supported_efforts) ? thinks.supported_efforts.filter(isLevel) : [];
  return [
    {
      provider: "openrouter" as const,
      model: id,
      name: typeof name === "string" ? name : id,
      // From the least to the most, as Claude Code has them.
      levels: reported.toSorted((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b)),
      readsImages: includes(made.input_modalities, "image"),
    },
  ];
}

const includes = (list: unknown, one: string) => Array.isArray(list) && list.includes(one);

/**
 * The name with a date that OpenRouter has for the version of a model that answers now. The answer itself doesn't
 * have it. The free and the paid version of a model have the same, so they count as one judge.
 */
export async function datedName(model: string) {
  const plain = model.replace(/:[^:/]*$/, "");
  try {
    const response = await look(`/model/${plain}`, { signal: AbortSignal.timeout(LONGEST_NAME_MS) });
    const { canonical_slug: dated } = dataIn(await response.json());
    if (typeof dated === "string") return dated;
  } catch {
    // The reply matters more than its exact name.
  }
  return plain;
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
