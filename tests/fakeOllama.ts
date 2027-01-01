// A scripted stand-in for Ollama itself: its list of models, what it says of each, and the answers it streams, in the
// form that the real one (0.40.25) gave on 2027-01-01.

/** What it streams: text, a wait in milliseconds, or how it ends if not in the usual way. */
export type Part = string | number | { thinks: string } | { finish: string } | { error: string } | { breakOff: true };

/** The parts of a stream, or a refusal before it begins. */
export type Answer = Part[] | { status: number; error: string };

export type Installed = {
  name: string;
  digest: string;
  // The most context that it takes.
  context: number;
  capabilities: string[];
  thinking?: { values: (boolean | string)[]; default: boolean | string };
  // It runs on a server of Ollama's, not here.
  remote?: { remote_model: string; remote_host: string };
};

const digest = (start: string) => start.padEnd(64, "0");

/** Reads images and can think or not. */
export const SEER: Installed = { name: "seer:4b", digest: digest("d8b0f5e9760c"), context: 262_144, capabilities: ["completion", "vision", "thinking"], thinking: { values: [true, false], default: true } };
/** Reads no images, and has levels. */
export const THINKER: Installed = { name: "thinker:20b", digest: digest("aa11bb22cc33"), context: 131_072, capabilities: ["completion", "thinking"], thinking: { values: ["low", "medium", "high"], default: "medium" } };
/** Takes little, and doesn't think. */
export const SMALL: Installed = { name: "small:1b", digest: digest("5ma110000001"), context: 8192, capabilities: ["completion"] };
/** Takes less than any request for tutoring. */
const TINY: Installed = { name: "tiny:1b", digest: digest("71a100000001"), context: 2048, capabilities: ["completion"] };
const INSTALLED: Installed[] = [
  SEER,
  THINKER,
  SMALL,
  TINY,
  { name: "embedder:latest", digest: digest("e3bed0000001"), context: 2048, capabilities: ["embedding"] },
  { name: "far:cloud", digest: digest("c10ud0000001"), context: 262_144, capabilities: ["completion"], remote: { remote_model: "far", remote_host: "https://ollama.com:443" } },
];

/** What a test changes about it. */
export type State = { models: Installed[]; version: string; isDown: boolean };
export const freshState = (): State => ({ models: [...INSTALLED], version: "0.40.25", isDown: false });

/** What the app asks it to answer. */
export type OllamaRequest = {
  model: string;
  truncate?: boolean;
  shift?: boolean;
  think?: boolean | string;
  options?: { num_ctx?: number };
  messages: { role: string; content: string; images?: string[] }[];
};

// It makes a little less of plain English than this.
const CHARACTERS_A_TOKEN = 4;

/** Answers a call to its address, without the address's start. */
export function ollama(path: string, init: RequestInit | undefined, answerTo: (request: OllamaRequest) => Answer, state: State): Response {
  const modelNamed = (name: string) => state.models.find((one) => one.name === name);
  if (path === "/api/version") return Response.json({ version: state.version });
  if (path === "/api/tags") {
    return Response.json({
      models: state.models.map(({ name, digest, context, capabilities, remote }) => ({ name, model: name, digest, details: { context_length: context }, capabilities, ...remote })),
    });
  }
  const request = JSON.parse(init?.body as string) as OllamaRequest;
  const model = modelNamed(request.model);
  if (!model) return refusal(404, `model '${request.model}' not found`);
  if (path === "/api/show") {
    const { capabilities, context, thinking } = model;
    return Response.json({ capabilities, thinking, details: {}, model_info: { "general.architecture": "made-up", "made-up.context_length": context } });
  }
  if (path !== "/api/chat") return refusal(404, "404 page not found");
  if (request.messages.some(({ images = [] }) => images.length > 0) && !model.capabilities.includes("vision")) {
    return refusal(400, "Multimodal data provided, but model does not support multimodal requests.");
  }
  const size = Math.ceil(request.messages.reduce((sum, { content }) => sum + content.length, 0) / CHARACTERS_A_TOKEN);
  const { num_ctx: room = 4096 } = request.options ?? {};
  if (request.truncate !== false && size > room) throw new Error("Ollama would have cut this prompt without a word.");
  const readsImages = model.capabilities.includes("vision");
  // Only for a model that reads no images would it drop the start of the prompt once the answer fills the context.
  if (request.shift !== false && !readsImages) throw new Error("Ollama would have cut this prompt while it answered, without a word.");
  // For such a model it then counts by itself, and doesn't say how much.
  if (size > room && !readsImages) return refusal(400, "the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length");
  if (size > room) return refusal(400, `request (${size} tokens) exceeds the available context size (${room} tokens), try increasing it`);
  const answer = answerTo(request);
  return Array.isArray(answer) ? stream(model.name, answer, init?.signal) : refusal(answer.status, answer.error);
}

const refusal = (status: number, error: string) => Response.json({ error }, { status });

function stream(model: string, parts: Part[], signal?: AbortSignal | null) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let aborted = false;
      signal?.addEventListener("abort", () => {
        aborted = true;
        controller.error(signal.reason);
      });
      const send = (line: object) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      const about = { model, created_at: "2027-01-01T10:00:00.000000000Z" };
      const end = (done_reason: string) => {
        send({ ...about, message: { role: "assistant", content: "" }, done: true, done_reason, total_duration: 1, load_duration: 1, prompt_eval_count: 10, prompt_eval_duration: 1, eval_count: 10, eval_duration: 1 });
        controller.close();
      };
      for (const part of parts) {
        if (aborted) return;
        if (typeof part === "string") send({ ...about, message: { role: "assistant", content: part }, done: false });
        else if (typeof part === "number") await new Promise((go) => void setTimeout(go, part));
        else if ("thinks" in part) send({ ...about, message: { role: "assistant", content: "", thinking: part.thinks }, done: false });
        else if ("breakOff" in part) return controller.close();
        else if ("finish" in part) return end(part.finish);
        else {
          send({ error: part.error });
          return controller.close();
        }
      }
      if (!aborted) end("stop");
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
}
