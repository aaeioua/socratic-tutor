// What the app reaches in a test about OpenRouter: the stand-in for it, the address that keeps its key, and the one that runs Claude Code.
import { vi } from "vitest";
import type { Access, ModelRequest, OfferedModel } from "../convex/model";
import { fakeFetch } from "./fakeModel";
import type { Step } from "./fakeModel";
import { openRouter } from "./fakeOpenRouter";
import type { Answer, Cap, OpenRouterRequest } from "./fakeOpenRouter";

const OPENROUTER = "https://openrouter.ai/api/v1";

type Claude = { access?: Access; offered?: OfferedModel[]; answer?: (request: ModelRequest) => Step[] };

/** Puts all of them in place of the network. Anything else that the app calls fails the test. */
export function standIns(answerTo: (request: OpenRouterRequest) => Answer, { access = null, offered, answer = () => [] }: Claude = {}) {
  // Whatever the computer that runs the tests has set.
  vi.stubEnv("OPENROUTER_API_KEY", undefined);
  vi.stubEnv("OPENROUTER_URL", undefined);
  const claude = fakeFetch(answer, access, offered);
  const called: string[] = [];
  const requests: OpenRouterRequest[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const state: { isDown: boolean; cap?: Cap } = { isDown: false };
  const fetched: typeof fetch = async (to, init) => {
    const url = to instanceof Request ? to.url : String(to);
    called.push(url);
    if (url.startsWith(`${OPENROUTER}/`)) {
      if (state.isDown) throw new TypeError("fetch failed");
      return await openRouter(url.slice(OPENROUTER.length), init, (request) => {
        requests.push(request);
        signals.push(init?.signal);
        return answerTo(request);
      }, state.cap);
    }
    if (url === process.env.KEY_URL) {
      vi.stubEnv("OPENROUTER_API_KEY", init?.method === "DELETE" ? undefined : (init?.body as string));
      return new Response(null, { status: 204 });
    }
    if (process.env.MODEL_URL && url.startsWith(process.env.MODEL_URL)) return await claude(to, init);
    throw new Error(`The app called ${url}.`);
  };
  vi.stubGlobal("fetch", vi.fn(fetched));
  return { called, requests, signals, state };
}
