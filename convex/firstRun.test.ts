import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fakeFetch, judged } from "../tests/fakeModel";
import { freshState, ollama, SMALL, THINKER } from "../tests/fakeOllama";
import { GOOD_KEY, KEY_WITHOUT_CREDIT } from "../tests/fakeOpenRouter";
import { ADDRESS, BESIDE } from "../tests/onOllama";
import { standIns } from "../tests/onOpenRouter";
import { api } from "./_generated/api";
import { FREE_MODELS } from "./freeModels";
import type { Access } from "./model";
import schema from "./schema";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const SIGNED_OUT: Access = { problem: { message: "The app isn't signed in to Claude.", command: "claude-login" } };
const SONNET = "claude-sonnet-5-6";
const HAIKU = "claude-haiku-5-5";

/** A new install, with stand-ins for all three providers. */
function newInstall(access: Access = SIGNED_OUT) {
  const claude = { access };
  standIns(() => [judged("other")]);
  const others = globalThis.fetch;
  const state = freshState();
  const fetched: typeof fetch = async (to, init) => {
    const url = to instanceof Request ? to.url : String(to);
    const at = [ADDRESS, BESIDE].find((one) => url.startsWith(`http://${one}/`));
    if (at) return ollama(url.slice(`http://${at}`.length), init, () => [judged("wrong"), "Not so."], state);
    if (url === process.env.MODEL_URL) return await fakeFetch(() => [judged("wrong"), "Not so."], claude.access)(to, init);
    return await others(to, init);
  };
  vi.stubGlobal("fetch", fetched);
  const learner = convexTest(schema).withIdentity({ subject: "learner" });
  return {
    learner,
    claude,
    ollama: state,
    firstRun: () => learner.query(api.firstRun.get),
    /** Opens the app, as the page does. */
    async open() {
      const { shows } = await learner.query(api.firstRun.get);
      if (shows === null) await learner.action(api.firstRun.look);
      return (await learner.query(api.firstRun.get)).shows;
    },
    fill: (provider: "claude" | "openrouter" | "ollama") => learner.action(api.firstRun.fill, { provider }),
    pick: (provider: "claude" | "openrouter" | "ollama") => learner.mutation(api.firstRun.pick, { provider }),
    /** The model of each job. */
    async models() {
      const { tutoring, concept_map: map, reading } = await learner.query(api.modelSettings.get);
      return [tutoring.model, map.model, reading?.model];
    },
  };
}

describe("the first run shows", () => {
  test("in a new install, until the Learner ends it, also once something is connected", async () => {
    const app = newInstall();
    expect(await app.open()).toBe(true);
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    expect(await app.open()).toBe(true);
    await app.learner.mutation(api.firstRun.finish);
    expect(await app.open()).toBe(false);
    await app.learner.action(api.openRouterKey.remove);
    expect(await app.open()).toBe(false);
  });

  test("not where Claude can answer already", async () => {
    const app = newInstall(null);
    expect(await app.open()).toBe(false);
    app.claude.access = SIGNED_OUT;
    expect(await app.open()).toBe(false);
  });

  test("as not yet known if Claude Code can't say, so that the next visit asks again", async () => {
    const app = newInstall(null);
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    await expect(app.open()).rejects.toThrow("fetch failed");
    expect(await app.firstRun()).toEqual({ shows: null });
    vi.stubGlobal("fetch", plain);
    expect(await app.open()).toBe(false);
  });

  test("not where a key or an address was entered before", async () => {
    const withKey = newInstall();
    await withKey.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    expect(await withKey.open()).toBe(false);
    const withAddress = newInstall();
    await withAddress.learner.action(api.ollamaAddress.save, { address: ADDRESS });
    expect(await withAddress.open()).toBe(false);
  });

  test("not in an install with a Project, though nothing is connected", async () => {
    const app = newInstall();
    await app.learner.mutation(api.goals.start, { goal: "Groups" });
    expect(await app.open()).toBe(false);
  });

  test("where Ollama only runs beside the app, because nobody has chosen it yet", async () => {
    const app = newInstall();
    vi.stubEnv("OLLAMA_BESIDE", BESIDE);
    expect(await app.open()).toBe(true);
  });
});

describe("the models are filled in", () => {
  test("for a key with credit, and for one without", async () => {
    const app = newInstall();
    await app.open();
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    await app.fill("openrouter");
    expect(await app.models()).toEqual(["anthropic/claude-sonnet-5.6", "anthropic/claude-sonnet-5.6", "anthropic/claude-haiku-5.5"]);
    expect(await app.firstRun()).toEqual({ shows: true, filledFor: "openrouter" });

    // So that the page has them filled in again.
    await app.learner.action(api.openRouterKey.save, { key: KEY_WITHOUT_CREDIT });
    expect(await app.firstRun()).toEqual({ shows: true });
    await app.fill("openrouter");
    expect(await app.models()).toEqual([FREE_MODELS, FREE_MODELS, FREE_MODELS]);
  });

  test("for Claude, and tested at once", async () => {
    const app = newInstall();
    await app.open();
    app.claude.access = null;
    await app.fill("claude");
    expect(await app.models()).toEqual([SONNET, SONNET, HAIKU]);
    expect(await app.firstRun()).toEqual({ shows: true, filledFor: "claude" });
    const short = async () => (await app.learner.query(api.modelTests.get, {})).short;
    for (let waited = 0; waited < 20 && (await short())?.status !== "complete"; waited++) await vi.advanceTimersByTimeAsync(1000);
    expect(await short()).toMatchObject({ model: SONNET, status: "complete", mistakes: [] });
  });

  test("for Ollama, with the one that was installed last and another for pages if that reads no images", async () => {
    const app = newInstall();
    vi.stubEnv("OLLAMA_BESIDE", BESIDE);
    await app.open();
    await app.fill("ollama");
    expect(await app.models()).toEqual(["seer:4b", "seer:4b", "seer:4b"]);
    app.ollama.models.unshift(...app.ollama.models.splice(1, 1));
    await app.fill("ollama");
    expect(await app.models()).toEqual(["thinker:20b", "thinker:20b", "seer:4b"]);
  });

  test("for Ollama without one that reads images, and not with one that holds too little", async () => {
    const app = newInstall();
    vi.stubEnv("OLLAMA_BESIDE", BESIDE);
    await app.open();
    const tiny = { ...SMALL, name: "tiny:1b", context: 2048 };
    app.ollama.models = [tiny, THINKER];
    await app.fill("ollama");
    expect(await app.models()).toEqual(["thinker:20b", "thinker:20b", undefined]);
    app.ollama.models = [];
    await expect(app.fill("ollama")).rejects.toMatchObject({ data: { message: "No model that can do a job is installed in Ollama." } });
  });

  test("only for the provider that is picked, and no more once the Learner has gone on", async () => {
    const app = newInstall();
    await app.open();
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    await app.pick("openrouter");
    await app.fill("openrouter");
    await app.pick("claude");
    await app.fill("claude");
    // A late one of a provider that was picked before.
    await app.fill("openrouter");
    expect(await app.models()).toEqual([SONNET, SONNET, HAIKU]);
    expect(await app.firstRun()).toEqual({ shows: true, picked: "claude", filledFor: "claude" });

    await app.pick("openrouter");
    await app.learner.mutation(api.firstRun.finish);
    await app.fill("openrouter");
    expect(await app.models()).toEqual([SONNET, SONNET, HAIKU]);
  });

  test("for the key that is there in the end, if it is replaced meanwhile", async () => {
    const app = newInstall();
    await app.open();
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    const plain = globalThis.fetch;
    let isReplaced = false;
    vi.stubGlobal("fetch", async (...call: Parameters<typeof fetch>) => {
      const answer = await plain(...call);
      if (!isReplaced && call[0] === "https://openrouter.ai/api/v1/models") {
        isReplaced = true;
        await app.learner.action(api.openRouterKey.save, { key: KEY_WITHOUT_CREDIT });
      }
      return answer;
    });
    await app.fill("openrouter");
    expect(await app.models()).toEqual([FREE_MODELS, FREE_MODELS, FREE_MODELS]);
    expect(await app.firstRun()).toEqual({ shows: true, filledFor: "openrouter" });
  });

  test("and a model that the Learner changes afterwards stays", async () => {
    const app = newInstall();
    await app.open();
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    await app.fill("openrouter");
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", provider: "openrouter", model: "z-ai/glm-5.3" });
    expect(await app.firstRun()).toEqual({ shows: true, filledFor: "openrouter" });
  });
});
