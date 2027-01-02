/** Asks a model in the Learner's own Ollama, through the AI SDK. */
// Its other half needs Node, which not all of the app's functions run in.
import { createOllama } from "ai-sdk-ollama/browser";
import { streamText } from "ai";
import type { ModelMessage as SdkMessage, UserContent } from "ai";
import { internal } from "./_generated/api";
import { fieldsOf } from "./checks";
import { tokensIn } from "./model";
import type { Asker, ModelEvent, ModelMessage, ModelRequest, Problem } from "./model";
import { NO_ADDRESS, ollamaUrl, readyOnOllama } from "./ollama";

// It would write what it thinks of a request to the log.
globalThis.AI_SDK_LOG_WARNINGS = false;

// Ollama's own is 5 minutes. Then it reads the whole Thread again, which can take as long without a graphics card.
const KEPT = "30m";

export async function* ollamaEvents(asker: Asker, request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent, void> {
  const { model, context, system, messages } = request;
  const address: string | null = await asker.ctx.runQuery(internal.ollamaAddress.current, { owner: asker.owner });
  if (!address) {
    yield { type: "problem", problem: NO_ADDRESS };
    return;
  }
  const ready = await readyOnOllama(address, model);
  if ("problem" in ready) {
    yield { type: "problem", problem: ready.problem };
    return;
  }
  if (signal.aborted) return;
  yield { type: "start", model: ready.judge };

  const noted: Noted = {};
  const ollama = createOllama({ baseURL: ollamaUrl(address), fetch: fetchNoting(noted, request, signal) });
  const { fullStream } = streamText({
    model: ollama(model, { options: { num_ctx: context }, keep_alive: KEPT }),
    instructions: system,
    messages: toSdk(messages),
    // The app itself decides on another try.
    maxRetries: 0,
    abortSignal: signal,
    // It would write the whole request to the log.
    onError: () => undefined,
  });
  try {
    for await (const part of fullStream) {
      if (part.type === "text-delta") yield { type: "text", text: part.text };
      // One in the middle of an answer is thrown instead.
      else if (part.type === "error") throw part.error;
      else if (part.type === "finish") {
        if (part.finishReason === "length") yield { type: "problem", problem: ranOut(context, ready.most), onlyThis: true };
        else yield { type: "done", model: ready.judge };
      }
    }
  } catch {
    // Without a word from Ollama, the connection is at fault. Not the error itself, which has the whole request in it.
    if (!noted.refusal) throw new Error("The connection to Ollama broke off.");
    yield { type: "problem", ...refusalFor(noted.refusal, request, ready.most) };
  }
}

/** What Ollama said instead of an answer, or in the middle of one, which has no status of its own. */
type Refused = { status?: number; said: string };
type Noted = { refusal?: Refused };

/**
 * Adds what the SDK leaves out: that Ollama must cut nothing, neither before it answers (`truncate`) nor once the answer
 * fills the context (`shift`), how much to think, and our own signal, which ends the request also while the prompt is
 * still being read. Notes what Ollama says if it refuses.
 */
function fetchNoting(noted: Noted, { effort }: ModelRequest, signal: AbortSignal): typeof fetch {
  return async (to, init) => {
    const asked = fieldsOf(typeof init?.body === "string" ? JSON.parse(init.body) : undefined);
    const body = JSON.stringify({ ...asked, truncate: false, shift: false, ...(effort && { think: effort === "none" ? false : effort }) });
    const response = await fetch(to, { ...init, body, signal, ...withPatience() });
    if (!response.ok) {
      const text = await response.text();
      noted.refusal = { status: response.status, said: errorIn(text) ?? text };
      return new Response(text, { status: response.status, headers: response.headers });
    }
    const decoder = new TextDecoder();
    const noting = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        // Ollama writes each line by itself.
        for (const line of decoder.decode(chunk, { stream: true }).split("\n")) {
          const said = line.startsWith('{"error"') ? errorIn(line) : undefined;
          if (said !== undefined) noted.refusal = { said };
        }
        controller.enqueue(chunk);
      },
    });
    return new Response(response.body?.pipeThrough(noting), { status: response.status, headers: response.headers });
  };
}

// From Node 24 on it is under the second name, and what Node 26 has under the first takes no limits.
const NODES_OWN = Symbol.for("undici.globalDispatcher.2");
const NODES_OLDER = Symbol.for("undici.globalDispatcher.1");

/**
 * Node's fetch gives up if an answer hasn't begun within 5 minutes, and Ollama says nothing while it reads the prompt.
 * There is no setting for that without a package that only runs in Node, but the class that Node uses itself takes one.
 * Convex's own runtime has no such class and no such limit.
 */
function withPatience(): object {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Node doesn't declare it.
  const { [NODES_OWN]: newer, [NODES_OLDER]: older } = globalThis as Partial<Record<typeof NODES_OWN | typeof NODES_OLDER, { constructor: new (limits: object) => object }>>;
  const own = newer ?? older;
  // `ask` has the limit that counts.
  return own ? { dispatcher: new own.constructor({ headersTimeout: 0, bodyTimeout: 0 }) } : {};
}

function errorIn(text: string) {
  try {
    const { error } = fieldsOf(JSON.parse(text));
    return typeof error === "string" ? error : undefined;
  } catch {
    return undefined;
  }
}

function refusalFor({ status, said }: Refused, request: ModelRequest, most: number | undefined): { problem: Problem; onlyThis?: true } {
  // Nothing about the request, because what Ollama says may quote it.
  console.error(`Ollama gave no answer: ${status ?? "in the middle"}`);
  const [, needed, room] = /\((\d+) tokens\) exceeds the available context size \((\d+) tokens\)/.exec(said) ?? [];
  if (needed && room) return { problem: tooLong(inWords(Number(needed)), Number(room), most), onlyThis: true };
  // For a model that reads no images, and in older versions, it doesn't say how much.
  if (/context length/i.test(said) && request.context) return { problem: tooLong(aboutIn(request), request.context, most), onlyThis: true };
  if (status === 503) return { problem: { message: "Ollama is busy with other requests.", onlyModel: true } };
  const hint = /memory/i.test(said) ? " A smaller model or context needs less." : "";
  return { problem: { message: `Ollama couldn't answer this. It says: “${said}”${hint}`, onlyModel: true }, onlyThis: true };
}

const inWords = (tokens: number) => tokens.toLocaleString("en");

/** Where the Learner can change it, unless the model takes no more. */
const more = (room: number | undefined, most: number | undefined) =>
  room !== undefined && most !== undefined && room >= most
    ? "This model takes no more, so choose another one in Settings, under Models."
    : "Raise the context for Ollama in Settings, under Models.";

/** About how much a request takes that was too long. Our own count may be too low. */
function aboutIn({ system, messages, context = 0 }: ModelRequest) {
  const images = messages.reduce((sum, { images = [] }) => sum + images.length, 0);
  const about = Math.ceil(tokensIn([system, ...messages.map(({ text }) => text)], images) / 1000) * 1000;
  return about > context ? `about ${inWords(about)}` : `more than ${inWords(context)}`;
}

function tooLong(needed: string, room: number, most: number | undefined): Problem {
  return { message: `This needs ${needed} tokens, and more for the answer. The context has ${inWords(room)}. ${more(room, most)}`, onlyModel: true };
}

function ranOut(room: number | undefined, most: number | undefined): Problem {
  return { message: `The answer didn't fit into the context${room ? ` of ${inWords(room)} tokens` : ""} any more. ${more(room, most)}`, onlyModel: true };
}

function toSdk(messages: ModelMessage[]): SdkMessage[] {
  return messages.map(({ role, text, images = [] }) => {
    if (role === "tutor") return { role: "assistant", content: text };
    const content: UserContent = images.flatMap(({ type, base64, label }) => [
      ...(label ? [{ type: "text" as const, text: label }] : []),
      { type: "file" as const, mediaType: type, data: base64 },
    ]);
    return { role: "user", content: [...content, { type: "text", text }] };
  });
}
