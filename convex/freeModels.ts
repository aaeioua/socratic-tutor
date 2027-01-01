/**
 * The free models that the app asks on OpenRouter, and how many requests a day they take. Nothing here can cost
 * anything: every name ends with ":free", and OpenRouter charges a request by the model that answers it.
 */
import type { Infer } from "convex/values";
import type { ModelRequest, Problem, Which } from "./model";
import type { freeDay } from "./schema";

/** Stands for the ones below, in this order. OpenRouter goes on to the next if one can't answer. */
export const FREE_MODELS = "free";

// OpenRouter takes three at most in one request. They were tried in January 2027, with text from Judson.
// The last is slower, but it forbids training to those who run it, so a Learner who lets none train still has a tutor.
const FOR_TUTORING = ["particle-ai/particle-1:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free"];
// None that takes the ban got through a Chapter in the five minutes that the app waits.
const FOR_THE_MAP = ["nvidia/nemotron-3-ultra-550b-a55b:free", "nvidia/nemotron-3.5-super-vl:free", "particle-ai/particle-1:free"];
// By OpenRouter's list, each of these reads images. Only the first has shown it, because Nvidia refused all pictures on the day of the trial.
const FOR_PICTURES = ["particle-ai/particle-1:free", "nvidia/nemotron-3.5-super-vl:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"];

/** Whether all those for tutoring read images too. */
export const FREE_TUTOR_READS_IMAGES = FOR_TUTORING.every((model) => FOR_PICTURES.includes(model));

// Of each day, kept for tutoring.
const KEPT_REQUESTS = 20;
// With fewer left, a Thread says so.
const FEW_REQUESTS = 10;
const LATE_RESET_MS = 5 * 60_000;

type FreeDay = Infer<typeof freeDay>;

export const isFreeOne = (model: string) => model.endsWith(":free");

/** Whether this is a free model, or stands for some. */
export const isFree = ({ provider, model }: Pick<Which, "provider" | "model">) =>
  provider === "openrouter" && (model === FREE_MODELS || isFreeOne(model));

/** The models that can answer a request for this one, the first choice first. */
export function candidatesFor(model: string, job: ModelRequest["job"]) {
  if (model !== FREE_MODELS) return [model];
  switch (job) {
    case "tutoring":
    case "judging":
      return FOR_TUTORING;
    case "concept_map":
      return FOR_THE_MAP;
    case "reading":
    case "careful_reading":
    case "photos":
      return FOR_PICTURES;
  }
}

/** How many requests are left today. What was seen before the day was over says nothing any more. */
export function freeLeft({ left, limit, resetsAt }: FreeDay, now: number) {
  return resetsAt <= now ? limit : left;
}

/** Whether so few are left that a Thread should say so. */
export const isNearlyOut = (day: FreeDay, now: number) => freeLeft(day, now) < FEW_REQUESTS;

/** Whether work in the background may take one more, with so many others under way that may not be counted yet. */
export const hasFreeRoom = (day: FreeDay, now: number, underWay = 0) => freeLeft(day, now) - underWay > KEPT_REQUESTS;

/** On about how many days work in the background takes so many requests, today included, if it takes as many as it may. */
export function daysFor(requests: number, day: FreeDay, now: number) {
  const [today, aDay] = [Math.max(0, freeLeft(day, now) - KEPT_REQUESTS), day.limit - KEPT_REQUESTS];
  if (requests <= today) return 1;
  return aDay > 0 ? 1 + Math.ceil((requests - today) / aDay) : undefined;
}

/** Why work in the background waits for tomorrow. */
export function whyFreeKept({ left, limit, resetsAt }: FreeDay): Problem {
  if (left <= 0) return freeUsedUp(resetsAt);
  const message = `${left} of today's ${limit} free requests on OpenRouter are left, and the app keeps the last ${KEPT_REQUESTS} for tutoring.`;
  return { message, until: resetsAt, ofKey: true, onlyFree: true };
}

export function freeUsedUp(until: number): Problem {
  return { message: "Today's free requests on OpenRouter are used up.", until, ofKey: true, onlyFree: true };
}

/** When a new day's requests are surely there. OpenRouter's day ends at midnight in UTC, but its count may be reset a little late, and two clocks differ. */
export function nextDay(now: number) {
  return new Date(now - LATE_RESET_MS).setUTCHours(24, 0, 0, 0) + LATE_RESET_MS;
}
