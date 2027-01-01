/** Asks a model on OpenRouter, through the AI SDK. */
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { streamText } from "ai";
import type { ModelMessage as SdkMessage, UserContent } from "ai";
import { isRecord, sure } from "./checks";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { FREE_MODELS, isFree } from "./freeModels";
import { routesFor, stillIn } from "./freeTraining";
import type { Route } from "./freeTraining";
import { countRequest } from "./model";
import type { ModelEvent, ModelMessage, ModelRequest, Payer, Problem } from "./model";
import { COUNTED_AFTER_MS, datedName, markOf, NO_KEY, openRouterKey, openRouterUrl } from "./openRouter";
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
export async function* openRouterEvents(asker: Payer, request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent, void> {
  const apiKey = openRouterKey();
  if (!apiKey) {
    yield { type: "problem", problem: NO_KEY };
    return;
  }

  try {
    yield* rounds(asker, request, apiKey, signal);
  } finally {
    // One that was stopped counts too. A paid reply has its own look.
    if (isFree(request)) await asker.ctx.scheduler.runAfter(COUNTED_AFTER_MS, internal.openRouterKey.look, { owner: asker.owner });
  }
}

async function* rounds(asker: Payer, request: ModelRequest, apiKey: string, signal: AbortSignal): AsyncGenerator<ModelEvent, void> {
  let waited = 0;
  for (const atLeast of [...WAITS_MS, Infinity]) {
    // Only a free model is ever let train, and only if the Learner allowed it. They may change that between two rounds.
    const routes = isFree(request) ? await routesFor(asker, request) : [{ models: [request.model], mayTrain: false }];
    if (!Array.isArray(routes)) {
      yield { type: "problem", problem: routes };
      return;
    }
    const refusal = yield* oneRound(asker, request, routes, apiKey, signal);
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

/** Asks along each route until there is an answer. Returns why there is none, if there is none: what may pass soon, if that is one of the reasons. */
async function* oneRound(asker: Payer, request: ModelRequest, routes: Route[], apiKey: string, signal: AbortSignal): AsyncGenerator<ModelEvent, Refusal | undefined> {
  let why: Refusal | undefined;
  for (const { models, mayTrain } of routes) {
    const route = { models: isFree(request) ? await stillIn(asker, { models, mayTrain }) : models, mayTrain };
    if (route.models.length === 0) {
      why ??= { problem: { message: "You didn't let this free model train on what you send, so the app doesn't ask it.", ofKey: true, onlyModel: true } };
      continue;
    }
    const refusal = yield* oneTry(asker, request, route, apiKey, signal);
    if (!refusal) return undefined;
    if (!isFree(request)) return refusal;
    if (refusal.isOfTraining && !route.mayTrain) {
      await asker.ctx.runMutation(internal.freeTraining.forget, { owner: asker.owner, models: route.models });
    }
    const { problem, hasBegun } = refusal;
    const said = { ...refusal, problem: inFreeWords(refusal, request, route) };
    // Anything else would keep the others from answering too.
    if (!problem.onlyModel || hasBegun || signal.aborted) return said;
    if (why?.againAfter === undefined) why = said;
  }
  return why;
}

/** What is different to say about free models. */
function inFreeWords({ problem, isOfTraining, againAfter }: Refusal, { model }: ModelRequest, { mayTrain }: Route): Problem {
  const only = { onlyModel: true as const, ofKey: true as const };
  if (isOfTraining && mayTrain) return { ...only, message: "The privacy settings of your OpenRouter account don't allow free models that may train on what you send. Allow it there, or choose another model." };
  if (isOfTraining) return { ...only, message: "A free model may now train on what you send, so nothing was sent to it. Try again, and the app asks you first if it has to." };
  if (model !== FREE_MODELS || !problem.onlyModel) return problem;
  return { ...problem, message: againAfter === undefined ? "None of the free models could answer on OpenRouter. Try again later, or choose another one under Models." : "The free models are busy or unavailable on OpenRouter." };
}

/** Asks once, and keeps what that is charged. Returns why there is no answer, if there is none. */
async function* oneTry(asker: Payer, request: ModelRequest, route: Route, apiKey: string, signal: AbortSignal): AsyncGenerator<ModelEvent, Refusal | undefined> {
  const { job, effort, system, messages } = request;
  const { models, mayTrain } = route;
  const model = sure(models[0]);
  const isThread = job === "tutoring";
  let cost: Id<"costs"> | undefined;
  const fetchCounted: typeof fetch = async (to, init) => {
    const response = await fetch(to, init);
    // It takes nothing for a request that it refuses. The ID comes before the first word, so that one that is stopped has it too.
    const paid = isFree(request) ? undefined : { keyMark: markOf(apiKey), generation: response.headers.get("X-Generation-Id") ?? undefined };
    if (response.ok) cost = await countRequest(asker, request, paid);
    return response;
  };
  const openRouter = createOpenRouter({ apiKey, baseURL: openRouterUrl(), fetch: fetchCounted });
  const { fullStream } = streamText({
    model: openRouter(model, { provider: { data_collection: mayTrain ? "allow" : "deny" }, ...(models.length > 1 && { models }) }),
    instructions: { role: "system", content: system, ...(isThread && { providerOptions: KEPT }) },
    messages: toSdk(messages, isThread),
    ...(effort && { providerOptions: { openrouter: { reasoning: { effort } } } }),
    // Each try costs the Learner something, so the app itself decides on another.
    maxRetries: 0,
    abortSignal: signal,
    // For the model's name, which should be there before the text, and for the charge.
    includeRawChunks: true,
    // It would write the whole request to the log.
    onError: () => undefined,
  });

  let answering: string | undefined;
  let hasText = false;
  let charge: number | undefined;
  try {
    for await (const part of fullStream) {
      if (part.type === "raw") {
        const { model: named, usage } = isRecord(part.rawValue) ? part.rawValue : {};
        if (isRecord(usage) && typeof usage.cost === "number") charge = usage.cost;
        if (answering !== undefined || typeof named !== "string") continue;
        answering = await datedName(named);
        yield { type: "start", model: answering };
      } else if (part.type === "text-delta") {
        hasText ||= part.text !== "";
        yield { type: "text", text: part.text };
      } else if (part.type === "error") {
        const refusal = refusalIn(part.error, apiKey);
        // What there is of the answer was paid for, and the Learner has seen it.
        return hasText ? { ...refusal, againAfter: undefined, hasBegun: true } : refusal;
      } else if (part.type === "finish") {
        // The stream ended, but the model hadn't.
        if (part.rawFinishReason === undefined) throw new Error("OpenRouter's answer broke off.");
        yield endingFor(part.finishReason, answering ?? model);
      }
    }
  } finally {
    // Also of one that was stopped or broke off, which ends before its charge comes.
    if (cost && !isFree(request)) {
      if (charge !== undefined) await asker.ctx.runMutation(internal.spending.settle, { cost, charge });
      else if (signal.aborted) {
        // What it was for may be deleted, and this action called off with it. Then no appointment that it makes is kept.
        await sleep(COUNTED_AFTER_MS);
        await asker.ctx.runAction(internal.spending.look, { cost });
      } else await asker.ctx.runMutation(internal.spending.lookSoon, { cost });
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
