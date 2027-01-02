import type { FunctionReturnType } from "convex/server";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { sure } from "./checks";
import type { Id } from "./_generated/dataModel";
import type { access, claudePlan, offeredModel, problem, requestJob, spentOn, which } from "./schema";

/**
 * The one way the app asks a model for anything. Behind it are the address that runs
 * Claude Code, openRouterModel.ts and ollamaModel.ts.
 */

export type Which = Infer<typeof which>;

export type ModelRequest = Which & {
  // modelSettings.ts says which model does a job, and how.
  // "concept_map" covers all that builds the Concept Map, from finding the Chapters on.
  // "reading" is for pictures of pages, and "careful_reading" for those that the Learner has read by the model for tutoring.
  // "photos" is for reading those of the Learner's handwriting. With "tutoring", they go with their messages.
  // "judging" is for a message whose reply doesn't say how it was judged.
  job: Infer<typeof requestJob>;
  system: string;
  // The Thread so far, ending with the message to answer. Other jobs have one message.
  messages: ModelMessage[];
};

/** An allowance that is used up, for which the Learner allowed paid extra usage until it returns. */
export type ExtraAllowed = { until: number; onlyModel?: true };

/** What the address is asked. */
export type ClaudeRequest = ModelRequest & { extraAllowed: ExtraAllowed[] };

/** On whose behalf a model is asked. */
export type Asker = { ctx: ActionCtx; owner: string };

/** The same with what the request is for, so that its cost can be listed there. */
export type Payer = Asker & { spentOn: Infer<typeof spentOn> };

export type ModelMessage = {
  role: "learner" | "tutor";
  text: string;
  images?: Image[];
};

/** What a picture may hold. Claude takes 5 MB, counted after it has been written as text. */
export const MOST_IMAGE_BYTES = 3_500_000;

export type Image = {
  type: "image/png" | "image/jpeg" | "image/webp";
  base64: string;
  // What the model is told right before it.
  label?: string;
};

export type Problem = Infer<typeof problem>;

/** What the address answers when it is asked for nothing else. */
export type Access = Infer<typeof access>;

/** What it answers at "/usage": how much of the Claude plan's allowances is used. */
export type PlanUse = Omit<Infer<typeof claudePlan>, "seenAt">;

/** What it answers a list of at "/models". */
export type OfferedModel = Infer<typeof offeredModel>;

/** What the address sends back, one JSON object a line. The last says how it ended. */
export type ModelEvent =
  // Which exact model has begun to answer. It may come again with a "restart".
  | { type: "start"; model: string }
  | { type: "text"; text: string }
  // The text so far doesn't count. It is written again from the start.
  | { type: "restart" }
  // Nothing has come yet, for this reason, and it is asked for again within seconds.
  | { type: "again"; problem: Problem }
  // The allowance is used up, and the plan goes on with paid extra usage. This request may be the first that is charged.
  | { type: "extra_usage"; until?: number; onlyModel?: true }
  // Work that can wait should, if it gives a reason: the allowance is nearly used up.
  | { type: "done"; model: string; nearLimit?: Problem }
  // Only this request gets no answer. Others still may.
  // `isHeld` if the app itself didn't send it, to be careful with the allowance.
  | { type: "problem"; problem: Problem; onlyThis?: true; isHeld?: true };

export class ModelError extends Error {
  constructor(
    readonly problem: Problem,
    // The fault is with this request, not the model, so another try costs as much again.
    readonly onlyThis = false,
  ) {
    super(problem.message);
  }
}

/** The app or the connection went away in the middle, so another try may work. */
export class BrokeOff extends Error {}

/**
 * The most that a request for tutoring may hold, in tokens. Claude Code shortens
 * a Thread by itself from 367,000 on, so this leaves room for the reply and for
 * a count that is only about right.
 */
export const MOST_TOKENS = 300_000;

// What a request may take of a model's context. The rest is for the reply, and for a count that is up to 15% too low:
// two models in Ollama made a token of 2.2 to 2.3 characters of dense maths, and of 4.2 of plain English.
const FOR_REQUEST = 0.75;

/** The most that a request should hold for a model with so much context, in tokens. Without a number, it is one of those with plenty. */
export function mostTokens(context?: number) {
  return context === undefined ? MOST_TOKENS : Math.min(MOST_TOKENS, Math.floor(context * FOR_REQUEST));
}

// Measured on Sonnet 5.6: 2.5 to 2.6 for whole Threads on maths, and 2.1 for the book's pages alone.
const CHARACTERS_A_TOKEN = 2.5;
// Measured on Sonnet 5.6, for one of 1,500 by 1,125 px. The page makes none larger, but a square one takes 2,900.
// A page is drawn to come to about the same.
const TOKENS_AN_IMAGE = 2200;

/** About how many tokens a model makes of these texts and so many photos or pictures of pages. Asking it would take a request. */
export function tokensIn(texts: string[], images: number) {
  return Math.ceil(texts.reduce((sum, { length }) => sum + length, 0) / CHARACTERS_A_TOKEN) + images * TOKENS_AN_IMAGE;
}

/** How much context a model in Ollama gets, in tokens, until the Learner changes it. Twice as much as a usual request for tutoring takes. */
export const DEFAULT_CONTEXT = 32_768;
/** With less, not even the tutor's instructions and a page or two fit. */
export const LEAST_CONTEXT = 8192;

const LONGEST_REPLY_MS = 5 * 60_000;
// Without a graphics card, a long prompt alone takes that long to read.
const LONGEST_ON_OLLAMA_MS = 25 * 60_000;
const LONGEST_CHECK_MS = 15_000;
// The address gives Claude Code 15 seconds, besides the time to start it.
const LONGEST_USAGE_MS = 30_000;

/**
 * Hands over all the text so far each time it changes, with the exact model that
 * is writing it, then returns that model, and why other work should wait if it should. If the reply
 * doesn't reach its end, throws a ModelError when a model said why, and BrokeOff
 * when nothing did. `onAgain` hears why nothing has come yet, if the model is asked again.
 */
export async function ask(
  asker: Payer,
  request: ModelRequest,
  onText: (soFar: string, model?: string) => void,
  signal: AbortSignal,
  onAgain?: (problem: Problem) => void,
): Promise<{ model: string; nearLimit?: Problem }> {
  const giveUp = new AbortController();
  signal.addEventListener("abort", () => giveUp.abort());
  let tookTooLong = false;
  const timer = setTimeout(() => {
    tookTooLong = true;
    giveUp.abort();
  }, request.provider === "ollama" ? LONGEST_ON_OLLAMA_MS : LONGEST_REPLY_MS);

  let text = "";
  let model: string | undefined;
  // openRouterModel.ts counts its own, because one call here can take several.
  let isCounted = request.provider === "openrouter";
  try {
    for await (const event of await eventsOf(asker, request, giveUp.signal)) {
      if (event.type === "start") {
        model = event.model;
        if (!isCounted) await countRequest(asker, request);
        isCounted = true;
      } else if (event.type === "text") onText((text += event.text), model);
      else if (event.type === "restart") onText((text = ""), model);
      else if (event.type === "again") onAgain?.(event.problem);
      else if (event.type === "extra_usage") await noteUsedUp(asker, request, event, true);
      else if (event.type === "done") return { model: event.model, nearLimit: event.nearLimit };
      else {
        if (request.provider === undefined && event.problem.until && !event.isHeld) await noteUsedUp(asker, request, event.problem, false);
        throw new ModelError(event.problem, event.onlyThis);
      }
    }
  } catch (error) {
    if (error instanceof ModelError) throw error;
    if (tookTooLong) throw new ModelError({ message: "The reply took too long." }, true);
    if (!signal.aborted) console.error("The model's address failed:", error);
  } finally {
    clearTimeout(timer);
  }
  throw new BrokeOff();
}

/** No whole reply, why, and whether the try counts as one that came to nothing. */
export type NoReply = { problem: Problem; broken: boolean };

/** A reply that is all there, the exact model that wrote it, and why other work should wait if it should. */
export type WholeReply = { reply: string; model: string; nearLimit?: Problem };

export type WholeRequest = { system: string; text: string; images?: Image[] };

/** Asks for a reply that is only of use when it is whole. */
export async function askForWhole(
  asker: Payer,
  job: Exclude<ModelRequest["job"], "tutoring">,
  which: Which,
  request: WholeRequest,
  signal: AbortSignal,
): Promise<WholeReply | NoReply> {
  const { system, ...message } = request;
  return await wholeReplyTo(asker, { job, ...which, system, messages: [{ role: "learner", ...message }] }, signal);
}

/** The same for a request that is made already. */
export async function wholeReplyTo(asker: Payer, request: ModelRequest, signal: AbortSignal): Promise<WholeReply | NoReply> {
  let reply = "";
  try {
    const end = await ask(
      asker,
      request,
      (soFar) => {
        reply = soFar;
      },
      signal,
    );
    return { reply, ...end };
  } catch (error) {
    if (error instanceof ModelError) return { problem: error.problem, broken: error.onlyThis };
    if (error instanceof BrokeOff) {
      return { problem: { message: "The connection to the model broke off." }, broken: false };
    }
    throw error;
  }
}

/**
 * Keeps count of a request that a model has taken, and returns the record of its cost. One that is paid for has the
 * mark of the key, and OpenRouter's ID of the answer.
 */
export async function countRequest({ ctx, owner, spentOn }: Payer, { job, provider, model, effort }: Which & Pick<ModelRequest, "job">, paid?: { keyMark: string; generation?: string }): Promise<Id<"costs">> {
  return await ctx.runMutation(internal.spending.begin, { owner, ...spentOn, job, provider, model, effort, ...paid });
}

/** Whether Claude Code is in this build. In the published one it isn't, and nothing is at its address. server/start.ts says so. */
export const hasClaude = () => process.env.WITHOUT_CLAUDE !== "yes";

/** What holds for a job that is set to Claude where there is none, as after restoring a Backup from a private build. */
export const NO_CLAUDE: Problem = {
  message: "This install can't use Claude. Choose another model in Settings, under Models, or in the project's settings if it has its own.",
  ofKey: true,
};

/** A problem as it holds in this install. One that was kept can name the command that signs in to Claude. */
export const asItIsHere = (problem?: Problem) => (problem?.command && !hasClaude() ? NO_CLAUDE : problem);

/** How the sign-in to Claude stands. Asks no model. Fails if the address can't be reached, which says nothing about the access. */
export async function currentAccess(): Promise<Access> {
  if (!hasClaude()) return { problem: NO_CLAUDE };
  const response = await call({ signal: AbortSignal.timeout(LONGEST_CHECK_MS) });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the same build of the app.
  return (await response.json()) as Access;
}

/** The models that Claude Code has. This asks no model either. */
export async function offeredModels(): Promise<OfferedModel[]> {
  if (!hasClaude()) return [];
  const response = await call({ signal: AbortSignal.timeout(LONGEST_CHECK_MS) }, "/models");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the same build of the app.
  return (await response.json()) as OfferedModel[];
}

/** How much of the Claude plan's allowances is used. This asks no model either. */
export async function planUse() {
  const response = await call({ signal: AbortSignal.timeout(LONGEST_USAGE_MS) }, "/usage");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the same build of the app.
  return (await response.json()) as PlanUse;
}

async function call(init: RequestInit, path = "") {
  const response = await fetch(`${sure(process.env.MODEL_URL)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.MODEL_SECRET}` },
  });
  if (!response.ok) throw new Error(`It answered ${response.status}.`);
  return response;
}

/** Keeps in mind that one of Claude's allowances is used up, and whether the plan goes on with paid extra usage. */
async function noteUsedUp({ ctx, owner }: Asker, { model }: ModelRequest, { until, onlyModel }: Pick<Problem, "until" | "onlyModel">, hasExtra: boolean) {
  await ctx.runMutation(internal.extraUsage.note, { owner, model: onlyModel && model, until, hasExtra });
}

/** What the model's provider sends back. */
async function eventsOf(asker: Payer, request: ModelRequest, signal: AbortSignal) {
  if (request.provider === undefined) return claudeEvents(asker, request, signal);
  // Only once it is needed. Each brings the AI SDK, and with that every function that has to do with a model would
  // take 11 ms longer to start, also the one that saves a reply as it grows.
  if (request.provider === "ollama") {
    const { ollamaEvents } = await import("./ollamaModel");
    return ollamaEvents(asker, request, signal);
  }
  const { openRouterEvents } = await import("./openRouterModel");
  return openRouterEvents(asker, request, signal);
}

async function* claudeEvents({ ctx, owner }: Asker, request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
  if (!hasClaude()) {
    yield { type: "problem", problem: NO_CLAUDE };
    return;
  }
  const { problem, extraAllowed }: FunctionReturnType<typeof internal.extraUsage.before> = await ctx.runQuery(internal.extraUsage.before, { owner, model: request.model });
  if (problem) {
    yield { type: "problem", problem, isHeld: true };
    return;
  }
  const { body } = await call({ method: "POST", body: JSON.stringify({ ...request, extraAllowed } satisfies ClaudeRequest), signal });
  if (!body) throw new Error("It answered with nothing.");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
    rest = sure(lines.pop());
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the same build of the app.
    for (const line of lines) yield JSON.parse(line) as ModelEvent;
  }
}
