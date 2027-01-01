/** What the app says about the spending limit that the Learner gave their OpenRouter key. The app has none of its own. */
import type { Infer } from "convex/values";
import type { Problem } from "./model";
import type { cap } from "./schema";

export type Cap = Infer<typeof cap>;

// The last of it is kept for tutoring, and only then does a Thread mention it.
const KEPT_SHARE = 0.1;

/** Whether work that can wait should, as far as is known. */
export function isNearCap(cap: Cap, now: number) {
  return leftForWaiting(cap, now) <= 0;
}

/** How much of the limit is left, in dollars. What was seen before it was reset says nothing any more. */
export function capLeft({ limit, left, resetsAt }: Cap, now: number) {
  return resetsAt !== undefined && resetsAt <= now ? limit : left;
}

/** How much of that the work that can wait may use. */
export function leftForWaiting(cap: Cap, now: number) {
  return capLeft(cap, now) - cap.limit * KEPT_SHARE;
}

/** Why work waits, or why no model can answer if nothing is left. */
export function whyKept({ limit, left, period, resetsAt }: Cap): Problem {
  if (left <= 0) return capReached({ limit, resetsAt, isForGood: !period });
  const message = `Only ${dollars(left)} of your OpenRouter key's ${dollars(limit)} limit is left, and the app keeps that for tutoring.`;
  return { message: period ? message : `${message} ${FOR_GOOD}`, until: resetsAt, ofKey: true };
}

const FOR_GOOD = "It never resets, so raise it on OpenRouter to go on.";

/** Why nothing more can be spent. It isn't always known how much the limit was, or when it resets. */
export function capReached({ limit, resetsAt, isForGood }: { limit?: number; resetsAt?: number; isForGood: boolean }): Problem {
  const message = `Your spending limit ${limit === undefined ? "" : `of ${dollars(limit)} `}on OpenRouter is used up.`;
  const wayOut = isForGood ? FOR_GOOD : "Raise it there, or wait if it resets.";
  return { message: resetsAt === undefined ? `${message} ${wayOut}` : message, until: resetsAt, ofKey: true };
}

const PERIODS = { daily: "today", weekly: "this week", monthly: "this month" };

/** How much of the limit is used, in the key's own period. */
export function capUsed({ limit, left, period }: Cap) {
  return `${dollars(limit - left)} of ${dollars(limit)} used ${period ? PERIODS[period] : "in total"}`;
}

export function dollars(amount: number) {
  const cents = Math.round(amount * 100);
  const minimumFractionDigits = cents % 100 === 0 ? 0 : 2;
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits });
}
