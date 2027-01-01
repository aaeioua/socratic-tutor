/** Why OpenRouter gave no answer, told apart by the status and by what its errors say besides. */
import { isRecord, timeIn } from "./checks";
import { freeUsedUp, nextDay } from "./freeModels";
import type { Problem } from "./model";
import { capReached } from "./spendingLimit";

export type Refusal = {
  problem: Problem;
  // The fault is with what was asked, so another try would end in the same way.
  onlyThis?: true;
  // Another try soon may work, but not before this many milliseconds.
  againAfter?: number;
  // Some of the answer had come already.
  hasBegun?: true;
  // Nobody who runs the model keeps to what the request says about training, so it went to none of them.
  isOfTraining?: true;
};

/** What OpenRouter says if nobody who runs a model keeps to what a request says about training. */
const isOfTraining = (status: number, said: string) => status === 404 && /data policy/i.test(said);

// A little more, because two clocks differ.
const LONGEST_MINUTE_MS = 90_000;

/** Reads an error of the AI SDK. Without a status there was no answer from OpenRouter either, so the connection is at fault. */
export function refusalIn(error: unknown, apiKey: string): Refusal {
  const { statusCode: status, message, data, responseHeaders } = recordIn(error);
  // Not the error itself, which has the whole request in it.
  if (typeof status !== "number") throw new Error("The connection to OpenRouter broke off.");
  // Nothing about the request but its status, because what OpenRouter says may quote it.
  console.error(`OpenRouter gave no answer: ${status}`);
  const said = typeof message === "string" ? message.replaceAll(apiKey, "…") : "";
  // A refusal has it a level deeper than an error in the stream.
  const answer = recordIn(data);
  const metadata = recordIn(answer.metadata ?? recordIn(answer.error).metadata);
  const headers = recordIn(responseHeaders);
  const wait = Number(headers["retry-after"]);
  if (status === 429) {
    const isOver = /free-models-per-day/.test(said);
    // Of the limits that have a reset, this is the only one that takes longer than a minute.
    const resetsAt = Number(headers["x-ratelimit-reset"]);
    if (isOver || resetsAt > Date.now() + LONGEST_MINUTE_MS) return { problem: freeUsedUp(nextDay(Date.now())) };
  }
  return refusalFor(status, said, metadata, wait > 0 ? wait * 1000 : 0);
}

function refusalFor(status: number, said: string, metadata: Record<string, unknown>, againAfter: number): Refusal {
  if (status === 401) return { problem: { message: "OpenRouter doesn't accept the app's key any more. Enter another one in Settings, under Models.", ofKey: true } };
  if ((status === 402 || status === 403) && isOfCap(metadata)) return { problem: capIn(metadata) };
  if (status === 402 && metadata.limit_source === "openrouter_in_flight_budget") {
    return { problem: { message: "OpenRouter is still settling what your earlier requests cost.", ofKey: true }, againAfter };
  }
  if (status === 402) return { problem: { message: "Your OpenRouter account has no credit left for this.", ofKey: true } };
  if (status === 403 && isOfFilter(said, metadata)) return { problem: { message: "A content filter stopped this request." }, onlyThis: true };
  if (isOfTraining(status, said)) {
    return { isOfTraining: true, problem: { message: "On OpenRouter, this model is only run by services that may train on what they are sent, so nothing was sent. Choose another one under Models.", onlyModel: true } };
  }
  // It may name a paid version to use instead. The Learner decides on that.
  if (status === 404) return { problem: { message: "OpenRouter doesn't have this model any more. Choose another one under Models.", onlyModel: true } };
  if (status === 408 || status === 429 || status >= 500) {
    const problem: Problem = { message: "The model is busy or unavailable on OpenRouter.", onlyModel: true };
    // The others have taken long already, or are faults of OpenRouter's own.
    return [429, 502, 503].includes(status) ? { problem, againAfter } : { problem };
  }
  const message = said ? `OpenRouter couldn't answer this. It says: “${said}”` : `OpenRouter couldn't answer this (${status}).`;
  return { problem: { message }, onlyThis: [400, 413, 422].includes(status) ? true : undefined };
}

// The key's own limit, or one that was set for the whole account or workspace.
const CAPS = new Set<unknown>(["openrouter_key_limit", "openrouter_guardrail_budget", "openrouter_workspace_budget"]);
const isOfCap = ({ limit_source: source, limit_usd: limit }: Record<string, unknown>) => CAPS.has(source) || typeof limit === "number";

function capIn({ limit_usd: limit, resets_at: resets }: Record<string, unknown>) {
  return capReached({
    limit: typeof limit === "number" ? limit : undefined,
    resetsAt: timeIn(resets),
    isForGood: resets === null,
  });
}

/** Whether a filter of OpenRouter's or of the model's service stopped it. Each says so in its own way. */
function isOfFilter(said: string, { error_type: type, reasons, patterns }: Record<string, unknown>) {
  return type === "content_policy_violation" || type === "refusal" || Array.isArray(reasons) || Array.isArray(patterns) || /\b(blocked|flagged)\b/i.test(said);
}

const recordIn = (value: unknown) => (isRecord(value) ? value : {});
