// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { freshState, ollama } from "../tests/fakeOllama";
import type { OllamaRequest } from "../tests/fakeOllama";
import { GOOD_KEY } from "../tests/fakeOpenRouter";
import { seconds } from "../tests/learnerInThread";
import { ADDRESS } from "../tests/onOllama";
import { onOpenRouter, withBooks } from "../tests/onOpenRouter";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { FREE_MODELS } from "./freeModels";
import type { Access, ModelRequest } from "./model";

const NOW = Date.UTC(2027, 0, 1, 12);
const HOUR = 60 * 60_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const SONNET = "claude-sonnet-5-6";
const OPUS = "claude-opus-5-6";
const PAID_SONNET = { provider: "openrouter", model: "anthropic/claude-sonnet-5.6" } as const;
const DATED_SONNET = "anthropic/claude-sonnet-5.6-20261221";
const FREE = { provider: "openrouter", model: FREE_MODELS } as const;
const SEER = { provider: "ollama", model: "seer:4b" } as const;
const ON_CLAUDE = { provider: undefined, model: SONNET };
const USED_UP = { message: "Your Claude allowance is used up.", until: NOW + 3 * HOUR };
const HELLO = [judged("other"), "Hello."];
type Job = "tutoring" | "concept_map" | "reading";
type Named = { provider?: "openrouter" | "ollama"; model: string };

/** A Learner in a Thread, tutored by Claude, whose message waits because the allowance is used up. */
async function waitingOnClaude({ key = GOOD_KEY, hasOllama = false, paid = true }: { key?: string | null; hasOllama?: boolean; paid?: boolean } = {}) {
  const claude: { scripts: Step[][]; requests: ModelRequest[]; access: Access } = { scripts: [], requests: [], access: null };
  const app = await onOpenRouter({
    key: null,
    claude: {
      answer: (request) => {
        claude.requests.push(request);
        return claude.scripts.shift() ?? [USED_UP];
      },
    },
  });
  if (!paid) {
    app.state.credit = { bought: 0, used: 0 };
    app.state.free = { left: 50, limit: 50 };
  }
  if (key) await app.save(key);
  const local = { ...freshState(), requests: [] as OllamaRequest[] };
  const others = fetch;
  vi.stubGlobal("fetch", vi.fn(async (to: string, init?: RequestInit) => {
    if (to === process.env.MODEL_URL && init?.method !== "POST" && claude.access) return Response.json(claude.access);
    if (!to.startsWith(`http://${ADDRESS}/`)) return await others(to, init);
    if (local.isDown) throw new TypeError("fetch failed");
    return ollama(to.slice(`http://${ADDRESS}`.length), init, (request) => {
      local.requests.push(request);
      return HELLO;
    }, local);
  }));
  if (hasOllama) await app.learner.action(api.ollamaAddress.save, { address: ADDRESS });
  const { learner, project } = app;
  const all = {
    ...app,
    claude,
    local,
    others: (job: Job = "tutoring", mustReadImages?: true) => learner.action(api.continuing.alternatives, { project, job, mustReadImages }),
    /** Presses the button under the last message. */
    async press(which: Named, job: Job = "tutoring") {
      const { _id: message, shown: text } = (await app.read()).at(-1)!;
      const said = await learner.action(api.continuing.goOn, { project, job, ...which, waiting: { message, text } });
      if (said.asks.length === 0) await app.replyEnds();
      return said;
    },
    changes: () => learner.query(api.continuing.changes, { project }),
    changeBack: (job: Job, ofProject?: Id<"projects">) => learner.mutation(api.continuing.changeBack, { job, project: ofProject }),
    own: async () => (await learner.query(api.modelSettings.getForProject, { project })).project,
    everywhere: async () => (await app.settings()).tutoring,
    last: async () => (await app.read()).at(-1)!,
    sendAgain: async () => {
      const { _id, shown } = (await app.read()).at(-1)!;
      await learner.mutation(api.messages.sendAgain, { message: _id, text: shown });
      await app.replyEnds();
    },
    async writes(text: string) {
      await app.send(text);
      await app.replyEnds();
    },
  };
  await all.writes("Hi");
  expect(await all.last()).toMatchObject({ shown: "Hi", status: "waiting", problem: USED_UP });
  return all;
}

describe("the models to continue on", () => {
  test("are one of each other provider that is set up, and say if one costs money", async () => {
    const app = await waitingOnClaude({ hasOllama: true });
    expect(await app.others()).toEqual([
      { ...PAID_SONNET, costsMore: true },
      { ...SEER, costsMore: false },
    ]);
  });

  test("are none without another provider", async () => {
    const app = await waitingOnClaude({ key: null });
    expect(await app.others()).toEqual([]);
  });

  test("leave out a provider that can't answer: no Ollama there, a key that is used up, an ended sign-in", async () => {
    const app = await waitingOnClaude({ hasOllama: true });
    app.local.isDown = true;
    app.state.cap = { limit: 10, left: 0, period: "monthly", resetsAt: null };
    app.state.free = { left: 0, limit: 50 };
    expect(await app.others()).toEqual([]);

    app.local.isDown = false;
    await app.press(SEER);
    // Claude said that its allowance is used up, and when it returns.
    expect(await app.others()).toEqual([]);
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(await app.others()).toEqual([{ ...ON_CLAUDE, costsMore: false }]);
    app.claude.access = { problem: { message: "Not signed in." } };
    expect(await app.others()).toEqual([]);
  });

  test("are free ones if the key has no credit, and the ones that the Learner uses elsewhere for the same job", async () => {
    const app = await waitingOnClaude({ paid: false });
    expect(await app.others()).toEqual([{ ...FREE, costsMore: false }]);

    app.state.credit = { bought: 10, used: 0 };
    const other = await app.t.run((ctx) => ctx.db.insert("projects", { owner: "learner", name: "Topology" }));
    await app.learner.action(api.modelSettings.chooseModel, { project: other, job: "tutoring", provider: "openrouter", model: "plain/seer" });
    expect(await app.others()).toEqual([{ provider: "openrouter", model: "plain/seer", costsMore: true }]);
  });

  test("don't say that one costs money if the one before did too", async () => {
    const app = await waitingOnClaude();
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", ...PAID_SONNET });
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(await app.others()).toEqual([{ ...ON_CLAUDE, costsMore: false }]);
  });

  test("can read images if they are to read pages", async () => {
    const app = await waitingOnClaude({ key: null, hasOllama: true });
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", provider: "ollama", model: "thinker:20b" });
    expect(await app.others("concept_map")).toEqual([{ provider: "ollama", model: "thinker:20b", costsMore: false }]);
    expect(await app.others("reading")).toEqual([{ ...SEER, costsMore: false }]);
    // The model for tutoring reads some pages again.
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", model: SONNET });
    await app.learner.action(api.modelSettings.chooseModel, { job: "concept_map", provider: "ollama", model: "thinker:20b" });
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(await app.others("tutoring", true)).toEqual([{ ...SEER, costsMore: false }]);
  });
});

describe("continuing", () => {
  test("sends the waiting message and changes the model everywhere, until it is changed back with its effort", async () => {
    const app = await waitingOnClaude();
    await app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "max" });
    app.answers.push(HELLO);
    await app.press(PAID_SONNET);

    expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hi", "Hello."]);
    expect(await app.last()).toMatchObject({ status: "complete", model: DATED_SONNET });
    expect(await app.everywhere()).toMatchObject(PAID_SONNET);
    expect(await app.own()).toEqual({});
    expect(await app.changes()).toEqual([{ job: "tutoring", from: ON_CLAUDE, to: PAID_SONNET }]);

    await app.changeBack("tutoring");
    expect(await app.everywhere()).toMatchObject({ model: SONNET, effort: "max" });
    expect((await app.everywhere()).provider).toBeUndefined();
    expect(await app.changes()).toEqual([]);
    app.claude.scripts.push(HELLO);
    await app.writes("And now?");
    expect(await app.last()).toMatchObject({ shown: "Hello.", model: "fake-1" });
  });

  test("changes the Project's own setting if it has one, and that one alone", async () => {
    const app = await waitingOnClaude();
    await app.learner.action(api.modelSettings.chooseModel, { project: app.project, job: "tutoring", model: OPUS });
    await app.press(PAID_SONNET);
    expect((await app.own()).tutoring).toMatchObject(PAID_SONNET);
    expect((await app.everywhere()).model).toBe(SONNET);
    expect(await app.changes()).toEqual([{ project: app.project, job: "tutoring", from: { provider: undefined, model: OPUS }, to: PAID_SONNET }]);

    await app.changeBack("tutoring", app.project);
    expect((await app.own()).tutoring).toMatchObject({ model: OPUS, effort: "low" });
  });

  test("has an install that never chose a model go by the app's own again", async () => {
    const app = await waitingOnClaude();
    await app.press(PAID_SONNET);
    await app.changeBack("tutoring");
    expect(await app.everywhere()).toMatchObject({ model: SONNET, effort: "low" });
    await expect(app.changeBack("tutoring")).rejects.toMatchObject({ data: { code: "NOT_CHANGED" } });
  });

  test("leads back to the first model after two presses, by the note or by a third press", async () => {
    const app = await waitingOnClaude({ hasOllama: true });
    await app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "max" });
    app.answers.push({ status: 402, error: { message: "Insufficient credits" } });
    await app.press(PAID_SONNET);
    await app.press(SEER);
    expect(await app.changes()).toMatchObject([{ job: "tutoring", from: { model: SONNET }, to: SEER }]);
    await app.changeBack("tutoring");
    expect(await app.everywhere()).toMatchObject({ model: SONNET, effort: "max" });

    await app.learner.action(api.continuing.goOn, { project: app.project, job: "tutoring", ...SEER });
    await app.learner.action(api.continuing.goOn, { project: app.project, job: "tutoring", ...ON_CLAUDE });
    expect(await app.everywhere()).toMatchObject({ model: SONNET, effort: "max" });
    expect(await app.changes()).toEqual([]);
  });

  test("leaves the note until it is put away or another model is chosen", async () => {
    const app = await waitingOnClaude();
    await app.press(PAID_SONNET);
    await app.learner.mutation(api.continuing.keep, { job: "tutoring" });
    expect(await app.changes()).toEqual([]);
    expect(await app.everywhere()).toMatchObject(PAID_SONNET);

    await app.changeBack("tutoring").catch(() => undefined);
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", model: SONNET });
    await app.writes("Once more.");
    await app.press(PAID_SONNET);
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", model: OPUS });
    expect(await app.changes()).toEqual([]);
  });

  test("keeps the results of both models apart", async () => {
    const app = await waitingOnClaude();
    app.claude.scripts.push([judged("other"), "Is N normal?", asks(1, "Is N normal in G?", "Yes.")], [judged("right"), "Yes. And why?", asks(2, "Why?", "So.")]);
    await app.sendAgain();
    await app.writes("It is.");
    await app.writes("Because.");
    app.answers.push([judged("right"), "Yes."]);
    await app.press(PAID_SONNET);
    expect((await app.log()).map(({ model }) => model)).toEqual(["fake-1", DATED_SONNET]);
  });

  test("shortens a Thread that is too long for the other model first", async () => {
    const app = await waitingOnClaude({ hasOllama: true });
    for (let i = 1; i <= 6; i++) {
      app.claude.scripts.push([judged("other"), `Reply ${i}. ${"So it goes. ".repeat(1600)}`]);
      if (i === 1) await app.sendAgain();
      else await app.writes(`Message ${i}.`);
    }
    await app.writes("Go on.");
    await app.press(SEER);
    expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
    const sent = app.local.requests.at(-1)!.messages.map(({ content }) => content).join("\n");
    expect(sent).toContain("Message 2.");
    expect(sent.length).toBeLessThan(32_768 * 4);
  });

  test("shortens it for a model on OpenRouter with little room too", async () => {
    const app = await waitingOnClaude();
    for (let i = 1; i <= 6; i++) {
      app.claude.scripts.push([judged("other"), `Reply ${i}. ${"So it goes. ".repeat(1600)}`]);
      if (i === 1) await app.sendAgain();
      else await app.writes(`Message ${i}.`);
    }
    await app.writes("Go on.");
    app.answers.push(HELLO);
    await app.press({ provider: "openrouter", model: "plain/seer" });
    expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
    expect(JSON.stringify(app.requests.at(-1)!.messages).length).toBeLessThan(32_768 * 4);
  });

  test("changes nothing if the message doesn't wait any more, or the model isn't there", async () => {
    const app = await waitingOnClaude();
    const { _id: message } = await app.last();
    app.claude.scripts.push(HELLO);
    await app.sendAgain();
    const go = (which: Named) => app.learner.action(api.continuing.goOn, { project: app.project, job: "tutoring", ...which, waiting: { message, text: "Hi" } });
    await expect(go(PAID_SONNET)).rejects.toMatchObject({ data: { code: "NOT_WAITING" } });
    await expect(go({ provider: "openrouter", model: "made/up" })).rejects.toMatchObject({ data: { code: "NOT_OFFERED" } });
    expect(await app.everywhere()).toMatchObject({ model: SONNET });
    expect(await app.changes()).toEqual([]);
  });

  test("never happens without a press, also after a restart, and also once the first model answers again", async () => {
    const app = await waitingOnClaude({ hasOllama: true });
    await app.others();
    await app.t.action(internal.carryOn.halt, {});
    await app.t.mutation(internal.carryOn.start, {});
    await vi.advanceTimersByTimeAsync(4 * HOUR);
    expect(await app.last()).toMatchObject({ shown: "Hi", status: "waiting" });
    expect(await app.everywhere()).toMatchObject({ model: SONNET });
    expect([app.requests, app.local.requests]).toEqual([[], []]);

    await app.press(SEER);
    await vi.advanceTimersByTimeAsync(4 * HOUR);
    const asked = app.claude.requests.length;
    await app.writes("Go on.");
    expect(app.claude.requests).toHaveLength(asked);
    expect(await app.everywhere()).toMatchObject(SEER);
  });

  test("first asks about free models that may train, and sends nothing until the Learner has said", async () => {
    const app = await waitingOnClaude({ paid: false });
    app.state.trains = { has: (model: string) => model.startsWith("particle") };
    const { asks: asked } = await app.press(FREE);
    expect(asked).toEqual(["particle-ai/particle-1:free"]);
    expect(app.requests).toEqual([]);
    expect(await app.everywhere()).toMatchObject({ model: SONNET });

    await app.learner.mutation(api.freeTraining.answer, { model: asked[0]!, mayTrain: false });
    expect(await app.press(FREE)).toEqual({ asks: [] });
    expect(await app.last()).toMatchObject({ status: "complete" });
    expect(app.requests.at(-1)!.models).not.toContain(asked[0]);
  });

  test("isn't offered on free models once the Learner has refused them all", async () => {
    const app = await waitingOnClaude({ paid: false });
    app.state.trains = { has: () => true };
    const { asks: asked } = await app.press(FREE);
    expect(asked).toHaveLength(3);
    for (const model of asked) await app.learner.mutation(api.freeTraining.answer, { model, mayTrain: false });
    expect(await app.others()).toEqual([]);
    await expect(app.press(FREE)).rejects.toMatchObject({ data: { code: "CANT_ANSWER" } });
    expect(await app.everywhere()).toMatchObject({ model: SONNET });
  });

  test("is only for the Learner whose Project it is", async () => {
    const app = await waitingOnClaude();
    const args = { project: app.project, job: "tutoring" as const };
    const stranger = app.t.withIdentity({ subject: "stranger" });
    await expect(stranger.action(api.continuing.alternatives, args)).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
    await expect(stranger.action(api.continuing.goOn, { ...args, ...PAID_SONNET })).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
    await expect(stranger.mutation(api.continuing.changeBack, args)).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
    expect(await stranger.query(api.continuing.changes, { project: app.project })).toEqual([]);
    const refused = { data: { code: "NOT_SIGNED_IN" } };
    await expect(app.t.action(api.continuing.alternatives, args)).rejects.toMatchObject(refused);
    await expect(app.t.action(api.continuing.goOn, { ...args, ...PAID_SONNET })).rejects.toMatchObject(refused);
    await expect(app.t.mutation(api.continuing.keep, args)).rejects.toMatchObject(refused);
  });
});

describe("work that waits", () => {
  test("goes on with the other model once that is pressed: a Chapter's Concepts, and its pages", async () => {
    const { app, first, refused, reading, requests } = await withBooks();
    const { learner } = app;
    const { project, source, rings } = first;
    refused.isOn = true;
    const thread = await app.start(rings);
    await app.reaches(thread, "waiting");
    expect(await app.until(reading(source), ({ problem }) => problem !== undefined)).toMatchObject({ waitsForModelOf: "reading" });

    expect(await learner.action(api.continuing.alternatives, { project, job: "concept_map" })).toEqual([{ ...ON_CLAUDE, costsMore: false }]);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect((await app.progress(thread))!.state).toBe("waiting");

    await learner.action(api.continuing.goOn, { project, job: "concept_map", model: SONNET });
    await app.reaches(thread, "found");
    expect(await reading(source)()).toMatchObject({ progress: { read: 0 } });

    const [pages] = await learner.action(api.continuing.alternatives, { project, job: "reading" });
    await learner.action(api.continuing.goOn, { project, job: "reading", model: pages!.model });
    await app.until(reading(source), ({ progress }) => progress === null);
    // The book's Project had models of its own.
    const changes = await learner.query(api.continuing.changes, { project });
    expect(changes.map(({ project, job }) => [project, job])).toEqual([[project, "concept_map"], [project, "reading"]]);
    expect(requests.length).toBeGreaterThan(0);
  });
});

describe("paid extra usage on a Claude plan", () => {
  const extraUsage = { until: NOW + 3 * HOUR };

  /** The Learner has just got the first reply that the plan may have charged for. */
  async function charged() {
    const app = await waitingOnClaude();
    app.claude.scripts.push([{ extraUsage }, ...HELLO]);
    await app.sendAgain();
    expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
    const question = () => app.learner.query(api.extraUsage.get);
    const answer = (isAllowed: boolean) => app.learner.mutation(api.extraUsage.answer, { isAllowed });
    return { ...app, question, answer };
  }

  test("is asked about before anything more is sent", async () => {
    const app = await charged();
    expect(await app.question()).toEqual([{ until: extraUsage.until, extra: "asks" }]);
    const asked = app.claude.requests.length;
    await app.writes("Go on.");
    expect(await app.last()).toMatchObject({ shown: "Go on.", status: "waiting", problem: { message: expect.stringContaining("paid extra usage") as string } });
    expect(app.claude.requests).toHaveLength(asked);
  });

  test("is used after a yes without another question, until the allowance has returned", async () => {
    const app = await charged();
    await app.answer(true);
    for (const text of ["One.", "Two."]) {
      app.claude.scripts.push([{ extraUsage }, ...HELLO]);
      await app.writes(text);
      expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
    }
    expect(await app.question()).toMatchObject([{ extra: "allowed" }]);

    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(await app.question()).toEqual([]);
    app.claude.scripts.push([{ extraUsage: { until: NOW + 8 * HOUR } }, ...HELLO]);
    await app.writes("Three.");
    expect(await app.question()).toMatchObject([{ extra: "asks" }]);
  });

  test("counts after a no as an allowance that is used up, and Claude is asked again once it returns", async () => {
    const app = await charged();
    await app.answer(false);
    const asked = app.claude.requests.length;
    await app.writes("Go on.");
    expect(await app.last()).toMatchObject({ status: "waiting", problem: { until: extraUsage.until } });
    expect(app.claude.requests).toHaveLength(asked);
    expect(await app.others()).toEqual([{ ...PAID_SONNET, costsMore: true }]);

    await vi.advanceTimersByTimeAsync(3 * HOUR);
    app.claude.scripts.push(HELLO);
    await app.sendAgain();
    expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
  });

  test("of one model alone leaves the others as they are, and a report without a time holds for five hours", async () => {
    const app = await waitingOnClaude();
    app.claude.scripts.push([{ extraUsage: { onlyModel: true } }, ...HELLO]);
    await app.sendAgain();
    expect(await app.learner.query(api.extraUsage.get)).toEqual([{ model: SONNET, until: expect.any(Number) as number, extra: "asks" }]);
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", model: OPUS });
    app.claude.scripts.push(HELLO);
    await app.writes("Go on.");
    expect(await app.last()).toMatchObject({ shown: "Hello.", status: "complete" });
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(await app.learner.query(api.extraUsage.get)).toEqual([]);
  });

  test("is never used in the background without a yes, and the work goes on after one", async () => {
    const app = await waitingOnClaude();
    app.claude.scripts.push([{ extraUsage }, ...HELLO]);
    await app.sendAgain();
    const asked = app.claude.requests.length;
    const reaches = (state: string) =>
      vi.waitFor(async () => expect((await app.learner.query(api.goals.get, { project: app.project })).draft).toMatchObject({ state }), { timeout: 20_000 });
    await app.learner.mutation(api.goals.save, { project: app.project, goal: "Galois theory" });
    await app.learner.mutation(api.goals.addConcepts, { project: app.project });
    await reaches("waiting");
    expect(app.claude.requests).toHaveLength(asked);

    await app.learner.mutation(api.extraUsage.answer, { isAllowed: false });
    await seconds(10);
    expect(app.claude.requests).toHaveLength(asked);
    app.claude.scripts.push([JSON.stringify({ no_map: "Made up." })]);
    await app.learner.mutation(api.extraUsage.answer, { isAllowed: true });
    await reaches("not_found");
    expect(app.claude.requests).toHaveLength(asked + 1);
  });

  test("is asked about again if an allowance that returns later is used up too", async () => {
    const app = await charged();
    await app.answer(true);
    app.claude.scripts.push([{ extraUsage: { until: NOW + 72 * HOUR } }, ...HELLO]);
    await app.writes("Go on.");
    expect(await app.question()).toEqual([{ until: NOW + 72 * HOUR, extra: "asks" }]);
    await app.answer(true);
    app.claude.scripts.push([{ extraUsage }, ...HELLO]);
    await app.writes("And on.");
    expect(await app.question()).toEqual([{ until: NOW + 72 * HOUR, extra: "allowed" }]);
  });

  test("is the Learner's alone to answer, and only while there is a question", async () => {
    const app = await waitingOnClaude();
    await expect(app.learner.mutation(api.extraUsage.answer, { isAllowed: true })).rejects.toMatchObject({ data: { code: "NOT_ASKED" } });
    await expect(app.t.mutation(api.extraUsage.answer, { isAllowed: true })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
    await expect(app.t.query(api.extraUsage.get)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  });
});

