// A scripted stand-in for OpenRouter itself: its list of models, its check of a key, and the
// answers it streams, in the form that the real one gave on 2027-01-01.

/** What it streams: text, a wait in milliseconds, or how it ends if not in the usual way. */
export type Part = string | number | { finish: string } | { error: { code: number; message: string; metadata?: object } } | { breakOff: true };

/** The parts of a stream, or a refusal before it begins. */
export type Answer = Part[] | { status: number; error: { message: string; metadata?: object }; retryAfter?: number };

/** What its key has of the spending limit that it was given. */
export type Cap = { limit: number; left: number; period: "daily" | "weekly" | "monthly" | null; resetsAt: string | null };
const CAP: Cap = { limit: 10, left: 6.6, period: "monthly", resetsAt: "2100-01-01T00:00:00.000Z" };

/** What the app asks it to answer. */
export type OpenRouterRequest = {
  model: string;
  provider?: { data_collection?: string };
  reasoning?: { effort?: string };
  messages: { role: string; content: string | Content[] }[];
};
type Content = { type: string; text?: string; image_url?: { url: string }; cache_control?: object };

export const GOOD_KEY = "sk-or-v1-planted-key-with-a-cap-7f3a";
export const KEY_WITHOUT_CAP = "sk-or-v1-planted-key-without-a-cap-9b2c";
const KEY_FOR_KEYS = "sk-or-v1-planted-key-that-manages-keys-11aa";

const TEXT = { input_modalities: ["text"], output_modalities: ["text"] };
const IMAGES = { input_modalities: ["text", "image"], output_modalities: ["text"] };
const PAID = { prompt: "0.000002", completion: "0.00001" };
const FREE = { prompt: "0", completion: "0" };
const CHAT = ["/api/v1/chat/completions"];
const ALL = { supported_efforts: ["max", "xhigh", "high", "medium", "low"] };

export const LISTED = [
  { id: "anthropic/claude-opus-5.6", canonical_slug: "anthropic/claude-opus-5.6-20261221", name: "Anthropic: Claude Opus 5.6", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "anthropic/claude-sonnet-5.6", canonical_slug: "anthropic/claude-sonnet-5.6-20261221", name: "Anthropic: Claude Sonnet 5.6", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "anthropic/claude-sonnet-5.6:batch", canonical_slug: "anthropic/claude-sonnet-5.6-20261221", name: "Anthropic: Claude Sonnet 5.6 (batch)", architecture: IMAGES, pricing: PAID, endpoints: ["/api/v1/batches"], reasoning: ALL },
  { id: "anthropic/claude-haiku-5.5", canonical_slug: "anthropic/claude-haiku-5.5-20261007", name: "Anthropic: Claude Haiku 5.5", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: { supported_efforts: [...ALL.supported_efforts, "none"] } },
  { id: "~anthropic/claude-sonnet-latest", canonical_slug: "~anthropic/claude-sonnet-latest", name: "Anthropic: Claude Sonnet Latest", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "z-ai/glm-5.3", canonical_slug: "z-ai/glm-5.3-20260816", name: "Z.ai: GLM 5.3", architecture: TEXT, pricing: PAID, endpoints: CHAT, reasoning: { supported_efforts: ["high", "minimal", "none"] } },
  { id: "z-ai/glm-5.3:free", canonical_slug: "z-ai/glm-5.3-20260816", name: "Z.ai: GLM 5.3 (free)", architecture: TEXT, pricing: FREE, endpoints: CHAT, reasoning: { supported_efforts: ["high", "minimal", "none"] } },
  { id: "plain/seer", canonical_slug: "plain/seer-20260101", name: "Plain: Seer", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: { mandatory: false } },
  { id: "plain/painter", canonical_slug: "plain/painter-20260101", name: "Plain: Painter", architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: PAID, endpoints: CHAT },
  { id: "openrouter/auto", canonical_slug: "openrouter/auto", name: "Auto Router", architecture: IMAGES, pricing: { prompt: "-1", completion: "-1" }, endpoints: CHAT },
];

/** Answers a call to its address, without the address's start. `answerTo` scripts what it streams, and `cap` is that of `GOOD_KEY`. */
export async function openRouter(path: string, init: RequestInit | undefined, answerTo: (request: OpenRouterRequest) => Answer, cap = CAP): Promise<Response> {
  const key = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "");
  const isKnown = key === GOOD_KEY || key === KEY_WITHOUT_CAP || key === KEY_FOR_KEYS;
  if (path === "/models") return Response.json({ data: LISTED });
  if (path.startsWith("/model/")) {
    const found = LISTED.find(({ id }) => id === path.slice("/model/".length));
    return found ? Response.json({ data: found }) : refusal(404, { message: "Model not found" });
  }
  if (!isKnown) return refusal(401, { message: "User not found." });
  if (path === "/key") {
    const { limit, left, period, resetsAt } = key === KEY_WITHOUT_CAP ? { limit: null, left: null, period: null, resetsAt: null } : cap;
    const budget = { scope: "key_limit", limit_usd: limit, remaining_usd: left, reset_interval: period, resets_at: resetsAt };
    const budgets = limit === null ? [] : [budget];
    return Response.json({ data: { label: "sk-or-v1-pla...", limit, limit_remaining: left, limit_reset: period, budgets, is_management_key: key === KEY_FOR_KEYS } });
  }
  if (path !== "/chat/completions") return refusal(404, { message: "Not Found" });
  const request = JSON.parse(init?.body as string) as OpenRouterRequest;
  const answer = answerTo(request);
  return Array.isArray(answer) ? stream(request.model, answer, init?.signal) : refusal(answer.status, answer.error, answer.retryAfter);
}

function refusal(status: number, error: { message: string; metadata?: object }, retryAfter?: number) {
  const headers = retryAfter === undefined ? undefined : { "Retry-After": String(retryAfter) };
  return Response.json({ error: { ...error, code: status } }, { status, headers });
}

function stream(model: string, parts: Part[], signal?: AbortSignal | null) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let aborted = false;
      signal?.addEventListener("abort", () => {
        aborted = true;
        controller.error(signal.reason);
      });
      const send = (line: string) => {
        if (!aborted) controller.enqueue(encoder.encode(`${line}\n\n`));
      };
      const chunk = (content: string, finish_reason: string | null = null, more: object = {}) =>
        send(
          `data: ${JSON.stringify({
            id: "gen-1",
            object: "chat.completion.chunk",
            created: 1,
            // Without the date, as the real one does.
            model,
            provider: "Stand-in",
            ...more,
            choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason }],
          })}`,
        );
      send(": OPENROUTER PROCESSING");
      chunk("");
      for (const part of parts) {
        if (aborted) return;
        if (typeof part === "string") chunk(part);
        else if (typeof part === "number") await new Promise((go) => void setTimeout(go, part));
        else if ("breakOff" in part) return controller.close();
        else if ("error" in part) {
          chunk("", "error", { error: part.error });
          return controller.close();
        } else {
          chunk("", part.finish);
          send("data: [DONE]");
          return controller.close();
        }
      }
      if (aborted) return;
      chunk("", "stop");
      send("data: [DONE]");
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}
