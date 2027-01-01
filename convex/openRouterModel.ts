/** Asks a model on OpenRouter, through the AI SDK. */
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { streamText } from "ai";
import type { ModelMessage as SdkMessage, UserContent } from "ai";
import { isRecord } from "./checks";
import type { ModelEvent, ModelMessage, ModelRequest } from "./model";
import { datedName, NO_KEY, openRouterKey, openRouterUrl } from "./openRouter";
import { refusalIn } from "./openRouterProblems";
import type { Refusal } from "./openRouterProblems";
import { sleep } from "./sleep";

// It would write what it thinks of a request to the log.
globalThis.AI_SDK_LOG_WARNINGS = false;

/**
 * Marks the end of what Claude is to keep for the next request. Without a mark it keeps nothing, and the whole
 * Thread costs its full price each time. An hour costs more to keep than the usual five minutes, but the Learner often
 * thinks or reads for longer than that. Other models do without marks.
 */
const KEPT = { openrouter: { cacheControl: { type: "ephemeral", ttl: "1h" } } };

// How long it waits before each other try, and the longest that it may wait in all.
const WAITS_MS = [3000, 5000];
const LONGEST_WAIT_MS = 10_000;

/** Asks, and asks again if the model is busy and nothing has come yet. OpenRouter takes nothing for a request that it refuses. */
export async function* openRouterEvents(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent, void> {
  const apiKey = openRouterKey();
  if (!apiKey) {
    yield { type: "problem", problem: NO_KEY };
    return;
  }

  let waited = 0;
  for (const atLeast of [...WAITS_MS, Infinity]) {
    const refusal = yield* oneTry(request, apiKey, signal);
    if (!refusal) return;
    const { problem, onlyThis, againAfter } = refusal;
    const wait = againAfter === undefined ? Infinity : Math.max(atLeast, againAfter);
    if (waited + wait > LONGEST_WAIT_MS) {
      yield { type: "problem", problem, onlyThis };
      return;
    }
    yield { type: "again", problem };
    await sleep(wait);
    waited += wait;
    if (signal.aborted) return;
  }
}

/** Asks once. Returns why there is no answer, if there is none. */
async function* oneTry(request: ModelRequest, apiKey: string, signal: AbortSignal): AsyncGenerator<ModelEvent, Refusal | undefined> {
  const { job, model, effort, system, messages } = request;
  const isThread = job === "tutoring";
  const openRouter = createOpenRouter({ apiKey, baseURL: openRouterUrl() });
  const { fullStream } = streamText({
    // Only from services that don't train on what they are sent.
    model: openRouter(model, { provider: { data_collection: "deny" } }),
    instructions: { role: "system", content: system, ...(isThread && { providerOptions: KEPT }) },
    messages: toSdk(messages, isThread),
    ...(effort && { providerOptions: { openrouter: { reasoning: { effort } } } }),
    // Each try costs the Learner something, so the app itself decides on another.
    maxRetries: 0,
    abortSignal: signal,
    // For the model's name, which should be there before the text.
    includeRawChunks: true,
    // It would write the whole request to the log.
    onError: () => undefined,
  });

  let answering: string | undefined;
  let hasText = false;
  for await (const part of fullStream) {
    if (part.type === "raw" && answering === undefined) {
      const named = isRecord(part.rawValue) ? part.rawValue.model : undefined;
      if (typeof named !== "string") continue;
      answering = await datedName(named);
      yield { type: "start", model: answering };
    } else if (part.type === "text-delta") {
      hasText ||= part.text !== "";
      yield { type: "text", text: part.text };
    } else if (part.type === "error") {
      const refusal = refusalIn(part.error, apiKey);
      // What there is of the answer was paid for, and the Learner has seen it.
      return hasText ? { ...refusal, againAfter: undefined } : refusal;
    } else if (part.type === "finish") {
      // The stream ended, but the model hadn't.
      if (part.rawFinishReason === undefined) throw new Error("OpenRouter's answer broke off.");
      yield endingFor(part.finishReason, answering ?? model);
    }
  }
  return undefined;
}

function endingFor(reason: string, model: string): ModelEvent {
  if (reason === "length") return { type: "problem", problem: { message: "The answer got too long for this model." }, onlyThis: true };
  if (reason === "content-filter") return { type: "problem", problem: { message: "The model declined to answer this." }, onlyThis: true };
  return { type: "done", model };
}

/** Each turn as a message of its own. In a Thread, the last two of the Learner's are marked: the request before this one ended at the first of them. */
function toSdk(messages: ModelMessage[], isThread: boolean): SdkMessage[] {
  const turns = messages.flatMap(({ role }, i) => (role === "learner" ? [i] : []));
  const marked = new Set(isThread ? turns.slice(-2) : []);
  return messages.map(({ role, text, images = [] }, i) => {
    if (role === "tutor") return { role: "assistant", content: text };
    const content: UserContent = images.flatMap(({ type, base64, label }) => [
      ...(label ? [{ type: "text" as const, text: label }] : []),
      { type: "file" as const, mediaType: type, data: base64 },
    ]);
    content.push({ type: "text", text, ...(marked.has(i) && { providerOptions: KEPT }) });
    return { role: "user", content };
  });
}
