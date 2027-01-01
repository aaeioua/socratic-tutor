/** Asks a model on OpenRouter, through the AI SDK. */
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { streamText } from "ai";
import type { ModelMessage as SdkMessage, UserContent } from "ai";
import { isRecord } from "./checks";
import type { ModelEvent, ModelMessage, ModelRequest, Problem } from "./model";
import { datedName, NO_KEY, openRouterKey, openRouterUrl } from "./openRouter";

// It would write what it thinks of a request to the log.
globalThis.AI_SDK_LOG_WARNINGS = false;

/**
 * Marks the end of what Claude is to keep for the next request. Without a mark it keeps nothing, and the whole
 * Thread costs its full price each time. An hour costs more to keep than the usual five minutes, but the Learner often
 * thinks or reads for longer than that. Other models do without marks.
 */
const KEPT = { openrouter: { cacheControl: { type: "ephemeral", ttl: "1h" } } };

export async function* openRouterEvents(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent, void> {
  const { job, model, effort, system, messages } = request;
  const apiKey = openRouterKey();
  if (!apiKey) {
    yield { type: "problem", problem: NO_KEY };
    return;
  }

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
  for await (const part of fullStream) {
    if (part.type === "raw" && answering === undefined) {
      const named = isRecord(part.rawValue) ? part.rawValue.model : undefined;
      if (typeof named !== "string") continue;
      answering = await datedName(named);
      yield { type: "start", model: answering };
    } else if (part.type === "text-delta") {
      yield { type: "text", text: part.text };
    } else if (part.type === "error") {
      yield problemIn(part.error, apiKey);
      return;
    } else if (part.type === "finish") {
      // The stream ended, but the model hadn't.
      if (part.rawFinishReason === undefined) throw new Error("OpenRouter's answer broke off.");
      yield endingFor(part.finishReason, answering ?? model);
    }
  }
}

function endingFor(reason: string, model: string): ModelEvent {
  if (reason === "length") return { type: "problem", problem: { message: "The answer got too long for this model." }, onlyThis: true };
  if (reason === "content-filter") return { type: "problem", problem: { message: "The model declined to answer this." }, onlyThis: true };
  return { type: "done", model };
}

/** Why there is no answer. Without a status there was none from OpenRouter either, so the connection is at fault. */
function problemIn(error: unknown, apiKey: string): ModelEvent {
  const { statusCode: status, message } = isRecord(error) ? error : {};
  // Not the error itself, which has the whole request in it.
  if (typeof status !== "number") throw new Error("The connection to OpenRouter broke off.");
  const said = typeof message === "string" ? message.replaceAll(apiKey, "…") : "";
  // Nothing about the request but its status, because what OpenRouter says may quote it.
  console.error(`OpenRouter gave no answer: ${status}`);
  // These are about what was asked, so another try would end in the same way.
  const onlyThis = [400, 413, 422].includes(status) ? (true as const) : undefined;
  return { type: "problem", problem: problemFor(status, said), onlyThis };
}

function problemFor(status: number, said: string): Problem {
  if (status === 401) return { message: "OpenRouter doesn't accept the app's key any more. Enter another one in Settings, under Models.", ofKey: true };
  if (status === 402) return { message: "Your OpenRouter account has no credit left for this.", ofKey: true };
  if (status === 404 && /data policy/i.test(said)) {
    return { message: "On OpenRouter, this model is only run by services that may train on what they are sent, so nothing was sent. Choose another one under Models.", onlyModel: true };
  }
  if (status === 404) return { message: "OpenRouter doesn't have this model any more. Choose another one under Models.", onlyModel: true };
  if (status === 408 || status === 429 || status >= 500) return { message: "The model is busy or unavailable on OpenRouter.", onlyModel: true };
  return { message: said ? `OpenRouter couldn't answer this. It says: “${said}”` : `OpenRouter couldn't answer this (${status}).` };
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
