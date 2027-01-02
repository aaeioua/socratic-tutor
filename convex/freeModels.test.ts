// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { judged } from "../tests/fakeModel";
import { GOOD_KEY, LISTED } from "../tests/fakeOpenRouter";
import type { Answer } from "../tests/fakeOpenRouter";
import { OPENING, seconds } from "../tests/learnerInThread";
import { imagesIn, onOpenRouter, withBooks } from "../tests/onOpenRouter";
import { api } from "./_generated/api";
import { FREE_MODELS } from "./freeModels";

const NOW = "2027-01-01T12:00:00.000Z";
// With five minutes for a count that OpenRouter resets late.
const TOMORROW = Date.UTC(2027, 0, 2, 0, 5);
const HOUR = 60 * 60;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const [FIRST, SECOND, THIRD] = ["particle-ai/particle-1:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free"] as const;
const READERS = ["particle-ai/particle-1:free", "nvidia/nemotron-3.5-super-vl:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"];
const dated = (model: string) => LISTED.find(({ id }) => id === model)?.canonical_slug ?? `${model.replace(":free", "")}-20261201`;
const HELLO: Answer = [judged("other"), "Hello."];
const saying = (words: string) => expect.stringContaining(words) as string;

type App = Awaited<ReturnType<typeof onOpenRouter>>;
const asked = (app: App) => app.learner.query(api.freeTraining.get);
const answer = (app: App, model: string, mayTrain: boolean) => app.learner.mutation(api.freeTraining.answer, { model, mayTrain });

/** A Learner whose key has no credit and who picked OpenRouter. `trains` are the models that refuse a ban on training. */
async function onFree({ trains = [] as string[], busy = [] as string[] } = {}) {
  const app = await onOpenRouter({ key: null });
  app.state.credit = { bought: 0, used: 0 };
  app.state.free = { left: 50, limit: 50 };
  app.state.trains = new Set(trains);
  app.state.busy = new Set(busy);
  await app.save(GOOD_KEY);
  await app.pick("openrouter");
  await seconds(1);
  return app;
}

describe("free models", () => {
  test("do all three jobs if OpenRouter is picked with a key that has no credit", async () => {
    for (const credit of [{ bought: 0, used: 0 }, { bought: 10, used: 10 }]) {
      const app = await onOpenRouter({ key: null });
      app.state.credit = credit;
      await app.save(GOOD_KEY);
      await app.pick("openrouter");
      const free = { provider: "openrouter", model: FREE_MODELS, levels: [] };
      expect(await app.settings()).toMatchObject({ tutoring: free, concept_map: free, reading: { ...free, readsImages: true } });
      vi.unstubAllEnvs();
    }
  });

  test("can be chosen for one job, and have no effort", async () => {
    const app = await onOpenRouter();
    await app.choose("tutoring", FREE_MODELS);
    const { tutoring, reading } = await app.settings();
    expect([tutoring.model, tutoring.effort, reading!.model]).toEqual([FREE_MODELS, undefined, "anthropic/claude-haiku-5.5"]);
    await expect(app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "low" })).rejects.toMatchObject({ data: { code: "NO_SUCH_LEVEL" } });
    await app.hears("Hi", HELLO);
    expect(app.requests.at(-1)!.reasoning).toBeUndefined();
  });

  test("go out in order, three at most and none that costs, and the reply keeps the one that answered", async () => {
    const app = await onFree();
    expect(await app.hears("Hi", HELLO)).toMatchObject({ shown: "Hello.", model: dated(FIRST) });
    expect(app.requests.at(-1)).toMatchObject({ model: FIRST, models: [FIRST, SECOND, THIRD] });
    app.state.busy!.add(FIRST);
    await app.hears("Hi", OPENING);
    expect(await app.hears("It is.", [judged("right"), "Yes."])).toMatchObject({ shown: "Yes.", model: dated(SECOND) });
    expect((await app.log()).map(({ model }) => model)).toEqual([dated(SECOND)]);
  });

  test.each([
    ["busy", "The free models are busy", 3],
    ["gone", "None of the free models could answer", 1],
  ] as const)("never lead to a paid one, also if all are %s", async (how, reason, tries) => {
    const app = await onFree();
    app.called.length = 0;
    app.state[how] = new Set([FIRST, SECOND, THIRD]);
    await app.send("Hi");
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hi", status: "waiting", problem: { message: saying(reason) } });
    expect(app.called.filter((url) => url.endsWith("/chat/completions"))).toHaveLength(tries);
    expect(app.sent.flatMap(({ model, models = [] }) => [model, ...models]).filter((model) => !model.endsWith(":free"))).toEqual([]);
  });

  test("for photos and pages are only ones that read images", async () => {
    const app = await onFree();
    app.answers.push(['<photo n="1">\n$x = 2$\n</photo>']);
    await app.learner.action(api.photos.read, { project: app.project, photos: [new Uint8Array([0xff, 0xd8, 0xff]).buffer] });
    expect(app.requests.at(-1)!.models).toEqual(READERS);
  });

  test("can be chosen one by one, with that one's own levels", async () => {
    const app = await onOpenRouter();
    await app.choose("tutoring", "z-ai/glm-5.3:free");
    await app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "minimal" });
    await app.hears("Hi", HELLO);
    expect(app.requests.at(-1)).toMatchObject({ model: "z-ai/glm-5.3:free", reasoning: { effort: "minimal" } });
    expect(app.requests.at(-1)!.models).toBeUndefined();
  });
});

describe("training", () => {
  const ALL = [FIRST, SECOND, THIRD];

  test("is forbidden for a model that takes the ban, and the Learner isn't asked", async () => {
    const app = await onFree();
    expect(await asked(app)).toEqual(expect.arrayContaining(ALL.map((model) => ({ model, training: "forbidden" }))));
    await app.hears("Hi", HELLO);
    expect(app.requests.at(-1)!.provider).toEqual({ data_collection: "deny" });
  });

  test("is asked about before anything of the Learner's is sent, and a yes is remembered for that model only", async () => {
    const app = await onFree({ trains: ALL });
    expect(await asked(app)).toEqual(expect.arrayContaining(ALL.map((model) => ({ model, training: "asks" }))));
    expect((await app.notice()).problem).toMatchObject({ message: saying("may train on what you send"), ofKey: true });
    const message = await app.hears("My secret");
    expect(message).toMatchObject({ shown: "My secret", status: "waiting", problem: { message: saying("nothing was sent") } });
    expect(JSON.stringify(app.sent)).not.toContain("My secret");

    await answer(app, SECOND, true);
    expect((await app.notice()).problem).toBeUndefined();
    app.answers.push(HELLO);
    await app.learner.mutation(api.messages.sendAgain, { message: message._id, text: "Hi" });
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hello.", model: dated(SECOND) });
    expect(app.requests.at(-1)).toMatchObject({ model: SECOND, provider: { data_collection: "allow" } });
    expect(app.requests.at(-1)!.models).toBeUndefined();
    await app.pick("claude");
    await app.choose("tutoring", FREE_MODELS);
    await seconds(1);
    expect(await app.hears("Hi", HELLO)).toMatchObject({ shown: "Hello." });
  });

  test("once allowed, has the short test done that got no answer without it", async () => {
    const app = await onFree({ trains: ALL });
    const short = async () => (await app.learner.query(api.modelTests.get, {})).short;
    expect(await short()).toMatchObject({ status: "ended", problem: { message: saying("may train on what you send") } });
    await answer(app, SECOND, true);
    for (let waited = 0; waited < 20 && (await short())?.status !== "complete"; waited++) await seconds(1);
    expect(await short()).toMatchObject({ model: FREE_MODELS, status: "complete" });
  });

  test("keeps a model from being used after a no, until the Learner changes that", async () => {
    const app = await onFree({ trains: ALL });
    for (const model of ALL) await answer(app, model, false);
    app.sent.length = 0;
    expect(await app.hears("Hi")).toMatchObject({ status: "waiting", problem: { message: saying("You didn't let the free models train") } });
    expect(app.sent).toEqual([]);
    await answer(app, THIRD, true);
    expect(await app.hears("Hi", HELLO)).toMatchObject({ shown: "Hello.", model: dated(THIRD) });
  });

  test("isn't allowed any more once the Learner says no, also for a message that is being tried again", async () => {
    const app = await onFree({ trains: ALL });
    for (const model of ALL) await answer(app, model, true);
    app.state.busy = new Set(ALL);
    await app.send("Hi");
    await seconds(1);
    app.sent.length = 0;
    for (const model of ALL) await answer(app, model, false);
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ status: "waiting", problem: { message: saying("You didn't let") } });
    expect(app.sent).toEqual([]);
  });

  test("is never allowed to one that takes the ban because another was allowed to", async () => {
    const app = await onFree({ trains: [FIRST, THIRD] });
    await answer(app, FIRST, true);
    await answer(app, THIRD, true);
    app.state.busy!.add(FIRST).add(SECOND);
    expect(await app.hears("Hi", HELLO)).toMatchObject({ shown: "Hello.", model: dated(THIRD) });
    const tried = app.sent.slice(-3).map(({ model, provider }) => [model, provider!.data_collection]);
    expect(tried).toEqual([[FIRST, "allow"], [SECOND, "deny"], [THIRD, "allow"]]);
  });

  test("isn't settled by a model that is busy, which is found out about later", async () => {
    const app = await onFree({ trains: [FIRST], busy: [SECOND, THIRD] });
    expect(await asked(app)).toEqual(expect.arrayContaining([{ model: FIRST, training: "asks" }, { model: SECOND }, { model: THIRD }]));
    app.state.busy = new Set();
    app.state.trains = new Set([FIRST, THIRD]);
    expect(await app.hears("Hi", HELLO)).toMatchObject({ shown: "Hello.", model: dated(SECOND) });
    expect(await asked(app)).toEqual(expect.arrayContaining([{ model: SECOND, training: "forbidden" }, { model: THIRD, training: "asks" }]));
  });

  test("is asked about if a model stops taking the ban", async () => {
    const app = await onFree();
    app.state.trains = new Set(ALL);
    expect(await app.hears("Hi")).toMatchObject({ status: "waiting", problem: { message: saying("nothing was sent") } });
    expect(await app.hears("Hi")).toMatchObject({ status: "waiting", problem: { message: saying("Say under Models") } });
    expect(app.requests).toEqual([]);
  });

  test("can't be answered for a model that wasn't asked about, or by a stranger", async () => {
    const app = await onFree();
    await expect(answer(app, FIRST, true)).rejects.toMatchObject({ data: { code: "NOT_ASKED" } });
    await expect(answer(app, "some/other:free", true)).rejects.toMatchObject({ data: { code: "NOT_ASKED" } });
    await expect(app.t.query(api.freeTraining.get)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
    await expect(app.t.mutation(api.freeTraining.answer, { model: FIRST, mayTrain: true })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  });
});

describe("the requests left today", () => {
  test("show in Settings, and in a Thread once fewer than 10 are left", async () => {
    const app = await onFree();
    app.state.free!.left = 11;
    await app.hears("Hi", HELLO);
    await seconds(10);
    expect((await app.key()).free).toEqual({ left: 10, limit: 50, resetsAt: TOMORROW });
    expect((await app.notice()).free).toBeUndefined();
    await app.hears("Hi", HELLO);
    await seconds(10);
    expect((await app.notice()).free).toEqual({ left: 9, limit: 50, resetsAt: TOMORROW });
    vi.setSystemTime(TOMORROW + 1000);
    expect((await app.notice()).free).toBeUndefined();
  });

  test("show above the message box after a photo was read too", async () => {
    const app = await onFree();
    app.state.free!.left = 9;
    app.answers.push(['<photo n="1">\n$x = 2$\n</photo>']);
    await app.learner.action(api.photos.read, { project: app.project, photos: [new Uint8Array([0xff, 0xd8, 0xff]).buffer] });
    await seconds(10);
    expect((await app.notice()).free).toMatchObject({ left: 8 });
  });

  test("stop the app when there are none, which keeps the message and says when they return", async () => {
    const app = await onFree();
    app.state.free!.left = 0;
    app.sent.length = 0;
    const message = await app.hears("Hi");
    expect(message).toMatchObject({ shown: "Hi", status: "waiting", problem: { message: "Today's free requests on OpenRouter are used up.", until: TOMORROW } });
    await seconds(60);
    expect(app.sent).toHaveLength(1);
    app.state.free!.left = 50;
    app.answers.push(HELLO);
    await app.learner.mutation(api.messages.sendAgain, { message: message._id, text: "Hi" });
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hello." });
  });
});

test("used-up requests and a withdrawn model are told apart from a busy one before anything is known of training", async () => {
  const app = await onFree({ busy: [FIRST, SECOND, THIRD] });
  app.state.busy = new Set();
  app.state.free!.left = 0;
  expect(await app.hears("Hi")).toMatchObject({ status: "waiting", problem: { message: saying("used up"), until: expect.any(Number) as number } });
  app.state.free!.left = 50;
  app.state.gone = new Set(["z-ai/glm-5.3:free"]);
  await app.choose("tutoring", "z-ai/glm-5.3:free");
  await seconds(1);
  expect(await app.hears("Hi")).toMatchObject({ status: "waiting", problem: { message: saying("doesn't have this model any more") } });
});

describe("a book on free models", () => {
  async function withFreeBooks(left: number) {
    const all = await withBooks();
    all.state.credit = { bought: 0, used: 0 };
    all.state.free = { left: 50, limit: 50 };
    await all.app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: all.first.project });
    await seconds(5);
    all.state.free.left = left;
    const book = () => all.app.learner.query(api.wholeBook.get, { source: all.first.source });
    return { ...all, free: all.state.free, book, findAll: () => all.app.learner.mutation(api.wholeBook.findConcepts, { source: all.first.source }) };
  }

  test("leaves the last 20 requests of the day to tutoring, and goes on by itself the next day", async () => {
    const all = await withFreeBooks(20);
    await all.findAll();
    const { chapters } = await all.app.until(all.book, ({ chapters }) => chapters.progress?.problem !== undefined);
    expect(chapters.progress!.problem).toMatchObject({ message: saying("20 of today's 50 free requests"), until: TOMORROW });
    await seconds(11 * HOUR);
    expect(all.requests).toEqual([]);
    all.free.left = 50;
    await seconds(HOUR + 10 * 60);
    await all.app.until(all.book, ({ chapters }) => chapters.left === 0 && chapters.progress === null);
  });

  test("never takes one of the last 20, though several pages are read at once", async () => {
    const all = await withFreeBooks(24);
    await all.app.start(all.first.groups);
    await all.app.until(all.reading(all.first.source), ({ problem }) => problem?.until !== undefined);
    await seconds(HOUR);
    expect(all.requests.some((one) => imagesIn(one).length > 0)).toBe(true);
    expect(all.free.left).toBeGreaterThanOrEqual(20);
  });

  test("goes on the next day, also if OpenRouter resets its count a little late", async () => {
    const all = await withFreeBooks(20);
    await all.findAll();
    await all.app.until(all.book, ({ chapters }) => chapters.progress?.problem !== undefined);
    await seconds(12 * HOUR + 60);
    expect(all.requests).toEqual([]);
    all.free.left = 50;
    await seconds(10 * 60);
    await all.app.until(all.book, ({ chapters }) => chapters.left === 0 && chapters.progress === null);
  });

  test("leaves the last 20 also if it first has to find out which models train", async () => {
    const all = await withBooks();
    all.state.credit = { bought: 0, used: 0 };
    all.state.free = { left: 21, limit: 50 };
    all.state.busy = new Set([...READERS, FIRST, SECOND, THIRD]);
    await all.app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: all.first.project });
    await seconds(5);
    all.state.busy = new Set();
    await all.app.learner.mutation(api.wholeBook.findConcepts, { source: all.first.source });
    await seconds(HOUR);
    expect(all.state.free.left).toBeGreaterThanOrEqual(20);
  });

  test("has a Chapter's Concepts found with 20 left if the Learner starts it", async () => {
    const all = await withFreeBooks(20);
    await all.app.start(all.first.rings);
    await all.app.until(() => all.app.concepts(all.first.project), (found) => found.length > 0);
    expect(all.requests.filter((one) => imagesIn(one).length > 0)).toEqual([]);
  });

  test("holds up no paid model when the day's requests are used up", async () => {
    const all = await withFreeBooks(0);
    await all.app.start(all.first.groups);
    await all.app.until(all.reading(all.first.source), ({ problem }) => problem !== undefined);
    all.state.credit = { bought: 20, used: 0 };
    await all.app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: all.second.project });
    await all.app.start(all.second.groups);
    const read = await all.app.until(all.reading(all.second.source), ({ progress }) => progress === null);
    expect(read.problem).toBeUndefined();
  });

  test("goes on once the Learner lets a model train", async () => {
    const all = await withBooks();
    all.state.credit = { bought: 0, used: 0 };
    all.state.trains = new Set([...READERS, FIRST, SECOND, THIRD]);
    await all.app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: all.first.project });
    await seconds(5);
    await all.app.start(all.first.groups);
    await all.app.until(all.reading(all.first.source), ({ problem }) => problem?.message.includes("may train") === true);
    expect(all.requests).toEqual([]);
    for (const { model } of await all.app.learner.query(api.freeTraining.get)) await all.app.learner.mutation(api.freeTraining.answer, { model, mayTrain: true });
    await all.app.until(all.reading(all.first.source), ({ progress }) => progress === null);
    expect(all.requests.some((one) => imagesIn(one).length > 0)).toBe(true);
  });
});
