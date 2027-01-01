// A scripted stand-in for OpenRouter itself: its list of models, its check of a key, and the
// answers it streams, in the form that the real one gave on 2027-01-01.

/** What it streams: text, a wait in milliseconds, or how it ends if not in the usual way. */
export type Part = string | number | { finish: string } | { error: { code: number; message: string; metadata?: object } } | { breakOff: true };

/** The parts of a stream, or a refusal before it begins. */
export type Answer = Part[] | { status: number; error: { message: string; metadata?: object }; retryAfter?: number };

/** What its key has of the spending limit that it was given. */
export type Cap = { limit: number; left: number; period: "daily" | "weekly" | "monthly" | null; resetsAt: string | null };
const CAP: Cap = { limit: 10, left: 6.6, period: "monthly", resetsAt: "2100-01-01T00:00:00.000Z" };

/** What a test changes about it. */
export type State = {
  cap?: Cap;
  // Whether anything was bought, and how much of that is left.
  credit?: { bought: number; used: number };
  // Today's requests to free models. An answer takes one.
  free?: { left: number; limit: number };
  // The models that are too busy, and those that were withdrawn.
  busy?: Set<string>;
  gone?: Set<string>;
  // Those that only run where what they are sent may be used for training.
  trains?: Pick<Set<string>, "has">;
  // What it charges for each answer of a paid model, in dollars.
  charge?: number;
  // What the key was used for this month, by whomever.
  usedThisMonth?: number;
  // It can't say yet what an answer was charged.
  isBehind?: boolean;
};

/** What each answer was charged, by its ID. */
const charges = new Map<string, number>();

const WITHOUT_CREDIT: State = { credit: { bought: 0, used: 0 }, free: { left: 9, limit: 50 }, trains: { has: (model: string) => model !== "z-ai/glm-5.3:free" } };

/** What the app asks it to answer. */
export type OpenRouterRequest = {
  model: string;
  // To be tried in this order.
  models?: string[];
  provider?: { data_collection?: string };
  reasoning?: { effort?: string };
  messages: { role: string; content: string | Content[] }[];
};
type Content = { type: string; text?: string; image_url?: { url: string }; cache_control?: object };

export const GOOD_KEY = "sk-or-v1-planted-key-with-a-cap-7f3a";
export const KEY_WITHOUT_CAP = "sk-or-v1-planted-key-without-a-cap-9b2c";
/** Of an account that never bought anything. Few free requests are left, and all free models but GLM 5.3 may train. */
export const KEY_WITHOUT_CREDIT = "sk-or-v1-planted-key-without-credit-4e1d";
const KEY_FOR_KEYS = "sk-or-v1-planted-key-that-manages-keys-11aa";

const TEXT = { input_modalities: ["text"], output_modalities: ["text"] };
const IMAGES = { input_modalities: ["text", "image"], output_modalities: ["text"] };
const PAID = { prompt: "0.000002", completion: "0.00001" };
const LITTLE = { prompt: "0.0000001", completion: "0.0000005" };
const FREE = { prompt: "0", completion: "0" };
const CHAT = ["/api/v1/chat/completions"];
const ALL = { supported_efforts: ["max", "xhigh", "high", "medium", "low"] };

export const LISTED = [
  { id: "anthropic/claude-opus-5.6", canonical_slug: "anthropic/claude-opus-5.6-20261221", name: "Anthropic: Claude Opus 5.6", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "anthropic/claude-sonnet-5.6", canonical_slug: "anthropic/claude-sonnet-5.6-20261221", name: "Anthropic: Claude Sonnet 5.6", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "anthropic/claude-sonnet-5.6:batch", canonical_slug: "anthropic/claude-sonnet-5.6-20261221", name: "Anthropic: Claude Sonnet 5.6 (batch)", architecture: IMAGES, pricing: PAID, endpoints: ["/api/v1/batches"], reasoning: ALL },
  { id: "anthropic/claude-haiku-5.5", canonical_slug: "anthropic/claude-haiku-5.5-20261007", name: "Anthropic: Claude Haiku 5.5", architecture: IMAGES, pricing: LITTLE, endpoints: CHAT, reasoning: { supported_efforts: [...ALL.supported_efforts, "none"] } },
  { id: "~anthropic/claude-sonnet-latest", canonical_slug: "~anthropic/claude-sonnet-latest", name: "Anthropic: Claude Sonnet Latest", architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: ALL },
  { id: "z-ai/glm-5.3", canonical_slug: "z-ai/glm-5.3-20260816", name: "Z.ai: GLM 5.3", architecture: TEXT, pricing: PAID, endpoints: CHAT, reasoning: { supported_efforts: ["high", "minimal", "none"] } },
  { id: "z-ai/glm-5.3:free", canonical_slug: "z-ai/glm-5.3-20260816", name: "Z.ai: GLM 5.3 (free)", architecture: TEXT, pricing: FREE, endpoints: CHAT, reasoning: { supported_efforts: ["high", "minimal", "none"] } },
  { id: "plain/seer", canonical_slug: "plain/seer-20260101", name: "Plain: Seer", context_length: 32_768, architecture: IMAGES, pricing: PAID, endpoints: CHAT, reasoning: { mandatory: false } },
  // It doesn't say what an answer costs.
  { id: "plain/riddle", canonical_slug: "plain/riddle-20260101", name: "Plain: Riddle", architecture: IMAGES, pricing: { prompt: "0.000002" }, endpoints: CHAT },
  { id: "plain/painter", canonical_slug: "plain/painter-20260101", name: "Plain: Painter", architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: PAID, endpoints: CHAT },
  { id: "openrouter/auto", canonical_slug: "openrouter/auto", name: "Auto Router", architecture: IMAGES, pricing: { prompt: "-1", completion: "-1" }, endpoints: CHAT },
];

const isFree = (model: string) => model.endsWith(":free");

/**
 * Answers a call to its address, without the address's start. `answerTo` scripts what it streams, except for a request
 * that only finds out whether a model takes the ban on training. The cap is that of `GOOD_KEY`.
 */
export async function openRouter(path: string, init: RequestInit | undefined, answerTo: (request: OpenRouterRequest) => Answer, state: State = {}): Promise<Response> {
  const key = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "");
  const isKnown = key === GOOD_KEY || key === KEY_WITHOUT_CAP || key === KEY_WITHOUT_CREDIT || key === KEY_FOR_KEYS;
  if (path === "/models") return Response.json({ data: LISTED });
  if (path.startsWith("/model/")) {
    const model = path.slice("/model/".length);
    const found = LISTED.find(({ id }) => id === model) ?? (isFree(model) && { id: model, canonical_slug: `${model.replace(":free", "")}-20261201` });
    return found ? Response.json({ data: found }) : refusal(404, { message: "Model not found" });
  }
  if (!isKnown) return refusal(401, { message: "User not found." });
  const { cap = CAP, credit = { bought: 20, used: 5 }, free = { left: 50, limit: 50 }, busy, gone, trains, charge = 0.01, usedThisMonth = 3.4, isBehind } = key === KEY_WITHOUT_CREDIT ? WITHOUT_CREDIT : state;
  if (path === "/credits") return Response.json({ data: { total_credits: credit.bought, total_usage: credit.used } });
  if (path === "/key") {
    const { limit, left, period, resetsAt } = key === KEY_WITHOUT_CAP || key === KEY_WITHOUT_CREDIT ? { limit: null, left: null, period: null, resetsAt: null } : cap;
    const budget = { scope: "key_limit", limit_usd: limit, remaining_usd: left, reset_interval: period, resets_at: resetsAt };
    const budgets = limit === null ? [] : [budget];
    return Response.json({ data: { label: "sk-or-v1-pla...", limit, limit_remaining: left, limit_reset: period, budgets, is_management_key: key === KEY_FOR_KEYS, is_free_tier: credit.bought === 0, usage_monthly: usedThisMonth, free_model_daily_requests: { used: free.limit - free.left, limit: free.limit, remaining: free.left } } });
  }
  if (path.startsWith("/generation?id=")) {
    const charged = isBehind ? undefined : charges.get(path.slice("/generation?id=".length));
    return charged === undefined ? refusal(404, { message: "Generation not found" }) : Response.json({ data: { total_cost: charged, usage: charged } });
  }
  if (path !== "/chat/completions") return refusal(404, { message: "Not Found" });
  const request = JSON.parse(init?.body as string) as OpenRouterRequest;
  const models = request.models ?? [request.model];
  if (models.length > 3) return refusal(400, { message: "'models' array must have 3 items or fewer." });
  const allowed = models.filter((model) => request.provider?.data_collection !== "deny" || !trains?.has(model));
  if (allowed.length === 0) return refusal(404, { message: "No endpoints found matching your data policy (Free model training). Configure: https://openrouter.ai/settings/privacy" });
  if (models.every(isFree) && free.left === 0) {
    const headers = { "X-RateLimit-Limit": String(free.limit), "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(new Date().setUTCHours(24, 0, 0, 0)) };
    return refusal(429, { message: "Rate limit exceeded: free-models-per-day" }, undefined, headers);
  }
  const there = allowed.filter((model) => !gone?.has(model));
  if (there.length === 0) return refusal(404, { message: `No endpoints found for ${allowed.at(-1)}. Use ${allowed.at(-1)!.replace(":free", "")} instead.` });
  const model = there.find((model) => !busy?.has(model));
  if (!model) return refusal(429, { message: "Provider returned error", metadata: { limit_source: "upstream_provider_shared_pool" } });
  const answer = onlyAsksForBan(request) ? ["Hello."] : answerTo(request);
  if (Array.isArray(answer) && isFree(model) && state.free) state.free.left -= 1;
  return Array.isArray(answer) ? stream(model, answer, isFree(model) ? 0 : charge, init?.signal) : refusal(answer.status, answer.error, answer.retryAfter);
}

/** Nothing else that the app sends goes without instructions. */
export const onlyAsksForBan = ({ messages }: OpenRouterRequest) => messages[0]?.role !== "system";

function refusal(status: number, error: { message: string; metadata?: object }, retryAfter?: number, more: Record<string, string> = {}) {
  const headers = { ...more, ...(retryAfter !== undefined && { "Retry-After": String(retryAfter) }) };
  return Response.json({ error: { ...error, code: status } }, { status, headers });
}

function stream(model: string, parts: Part[], charge: number, signal?: AbortSignal | null) {
  const id = `gen-${crypto.randomUUID()}`;
  charges.set(id, charge);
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
            id,
            object: "chat.completion.chunk",
            created: 1,
            // Without the date, as the real one does.
            model,
            provider: "Stand-in",
            ...more,
            choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason }],
          })}`,
        );
      // The reason comes again with what the answer was charged.
      const end = (reason: string) => {
        chunk("", reason);
        const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: charge };
        chunk("", reason, { usage });
        send("data: [DONE]");
        controller.close();
      };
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
          return end(part.finish);
        }
      }
      if (aborted) return;
      end("stop");
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream", "X-Generation-Id": id } });
}
