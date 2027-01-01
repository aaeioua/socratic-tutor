/** What the app asks OpenRouter besides its models' answers, which are in openRouterModel.ts. */
import type { Infer } from "convex/values";
import { ConvexError } from "convex/values";
import { fieldsOf, isRecord } from "./checks";
import type { OfferedModel, Problem } from "./model";
import { effortLevel } from "./schema";

const LONGEST_LOOK_MS = 15_000;
// The reply waits for it, so it isn't waited for long.
const LONGEST_NAME_MS = 5000;

export const NO_KEY: Problem = { message: "The app has no OpenRouter key. Enter one in Settings, under Models.", ofKey: true };

/** Where OpenRouter is. Only the browser tests set another address. */
export const openRouterUrl = () => process.env.OPENROUTER_URL ?? "https://openrouter.ai/api/v1";

/** The Learner's key. It never goes into a table, a log line or an error. */
export const openRouterKey = () => process.env.OPENROUTER_API_KEY;

/** Asks OpenRouter about a key. Returns whether it has a spending limit, or refuses it with the reason. */
export async function checkKey(key: string) {
  // So it can't break out of the header that it goes in, or the file that sets it.
  if (!/^sk-or-[\w-]{10,200}$/.test(key)) throw refused("This isn't an OpenRouter key. One begins with “sk-or-”.");
  const response = await look("/key", { headers: { Authorization: `Bearer ${key}` } });
  if (response.status === 401 || response.status === 403) {
    throw refused("OpenRouter doesn't know this key. It may have been deleted or switched off, or not copied as a whole.");
  }
  if (!response.ok) throw notReached();
  const { limit, is_management_key: managesKeys } = dataIn(await response.json());
  if (managesKeys === true) throw refused("This key only manages other keys. Make one for asking models.");
  return { hasCap: typeof limit === "number" };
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
