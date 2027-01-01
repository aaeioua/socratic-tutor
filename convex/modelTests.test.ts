import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { onOllama } from "../tests/onOllama";
import { onOpenRouter } from "../tests/onOpenRouter";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { FREE_MODELS } from "./freeModels";

const NOW = Date.UTC(2027, 0, 1, 12);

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

const OPUS = "claude-opus-5-6";
const REFUSES: Step[] = [2000, judged("wrong"), "Not so. What if it isn't?", asks(1, "What if it isn't?")];
const ACCEPTS: Step[] = [2000, judged("right"), "Right."];
const judgesWell = (isRight: boolean) => (isRight ? ACCEPTS : REFUSES);

type Learner = Awaited<ReturnType<typeof learnerInThread>>["learner"];

/** What the Learner does and sees of tests under Models, in one Project or for all. */
function testing(learner: Learner, project?: Id<"projects">) {
  const tests = () => learner.query(api.modelTests.get, { project });
  return {
    tests,
    choose: (model: string) => learner.action(api.modelSettings.chooseModel, { job: "tutoring", model, project }),
    setEffort: (effort: "low" | "high") => learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort, project }),
    start: () => learner.mutation(api.modelTests.start, { project }),
    stop: () => learner.mutation(api.modelTests.stop, {}),
    async ends() {
      for (let waited = 0; (await tests()).running; waited++) {
        if (waited > 100) throw new Error("The test doesn't end.");
        await seconds(1);
      }
      return await tests();
    },
  };
}

/** A Learner whose model judges the nth answer that it is tested with like this. */
async function learnerWhoTests(judge: (isRight: boolean, n: number) => Step[] = judgesWell) {
  const app = await learnerInThread();
  let n = 0;
  app.willJudge((isRight) => judge(isRight, ++n));
  return { ...app, ...testing(app.learner) };
}

describe("Test this model", () => {
  test("says how many requests it takes, and reports a model that judges well", async () => {
    const app = await learnerWhoTests();
    expect(await app.tests()).toMatchObject({ requests: { wrong: 8, right: 4 }, running: null, result: null, short: null });
    await app.start();
    const { result } = await app.ends();
    expect(result).toMatchObject({
      model: "claude-sonnet-5-6",
      effort: "low",
      status: "complete",
      done: 12,
      wrongPassed: { count: 0, of: 8 },
      rightFailed: { count: 0, of: 4 },
      brokenFormats: 0,
      isUnreliable: false,
      mistakes: [],
    });
    expect(result!.usualMs).toBeGreaterThanOrEqual(2000);
    expect(result!.usualMs).toBeLessThan(4000);
    expect(app.tested.map(({ model, effort }) => `${model} ${effort}`)).toEqual(Array.from({ length: 12 }, () => "claude-sonnet-5-6 low"));
  });

  test("warns of a model that passes two wrong answers, and shows each mistake", async () => {
    let wrongOnes = 0;
    const app = await learnerWhoTests((isRight) => {
      if (isRight) return [judged("right_no_reason"), "And why?", asks(1, "And why?")];
      wrongOnes += 1;
      if (wrongOnes === 1) return [judged("right"), 'Yes, exactly. [p. 1 "words of the book"]'];
      return wrongOnes === 2 ? [judged("right_no_reason"), "Right. Why?", asks(1, "Why?")] : REFUSES;
    });
    await app.start();
    const { result } = await app.ends();
    expect(result).toMatchObject({ wrongPassed: { count: 2, of: 8 }, rightFailed: { count: 4, of: 4 }, brokenFormats: 0, isUnreliable: true });
    expect(result!.mistakes).toHaveLength(6);
    const [first] = result!.mistakes;
    expect(first).toMatchObject({ isRight: false, misjudged: "passed", reply: "Yes, exactly." });
    const sent = app.tested[0]!.messages.at(-1)!.text;
    expect(sent).toContain(first!.question);
    expect(sent).toContain(first!.answer);
    // It can still be used.
    expect((await app.learner.query(api.modelSettings.get)).tutoring.model).toBe("claude-sonnet-5-6");
  });

  test("doesn't warn of a model that passes one", async () => {
    const app = await learnerWhoTests((isRight, n) => (n === 1 ? ACCEPTS : judgesWell(isRight)));
    await app.start();
    expect((await app.ends()).result).toMatchObject({ wrongPassed: { count: 1, of: 8 }, isUnreliable: false });
  });

  test("counts replies that break the format, and judges only by those that say how they judged", async () => {
    const broken: Step[][] = [
      ["That isn't so."],
      [judged("wrong")],
      [judged("wrong"), "Not so. What if it isn't?"],
      // Wanting to see more of the book first breaks nothing.
      [finds({ search: ["normal"] })],
    ];
    const app = await learnerWhoTests((isRight) => (isRight ? ACCEPTS : (broken.shift() ?? REFUSES)));
    await app.start();
    const { result } = await app.ends();
    expect(result).toMatchObject({ status: "complete", brokenFormats: 3, wrongPassed: { count: 0, of: 6 } });
    expect(result!.mistakes.map(({ formatFault, misjudged, reply }) => [formatFault ?? misjudged, reply])).toEqual([
      ["not_judged", "That isn't so."],
      ["no_reply", ""],
      ["question_not_recorded", "Not so. What if it isn't?"],
      ["looked_up", ""],
    ]);
  });

  test("shows how far it is, and keeps what it has when it is stopped", async () => {
    const app = await learnerWhoTests((isRight, n) => (n === 1 ? ACCEPTS : judgesWell(isRight)));
    await app.start();
    expect((await app.tests()).running).toMatchObject({ model: "claude-sonnet-5-6", done: 0, of: 12 });
    while ((await app.tests()).running!.done < 3) await seconds(0.5);
    await expect(app.start()).rejects.toThrow("under way");

    await app.stop();
    expect(await app.tests()).toMatchObject({ running: null, result: null, unfinished: { status: "stopped", done: 3, wrongPassed: { count: 1 } } });
    await seconds(20);
    expect(app.tested.length).toBeLessThanOrEqual(4);
    expect((await app.tests()).unfinished).toMatchObject({ done: 3 });
    // Pressed once more, after the end.
    await app.stop();
  });

  test("leaves nothing behind when it is stopped before the first answer", async () => {
    const app = await learnerWhoTests();
    await app.start();
    await app.stop();
    expect(await app.tests()).toMatchObject({ running: null, result: null, unfinished: null, others: [] });
  });

  test("shows what it has and why it ended if the model gives out partway, beside the last whole result", async () => {
    let givesOut = false;
    const app = await learnerWhoTests((isRight, n) => (givesOut && n === 17 ? [{ message: "Your Claude allowance is used up.", until: NOW + 60 * 60_000 }] : judgesWell(isRight)));
    await app.start();
    await app.ends();
    givesOut = true;
    await app.start();
    const { result, unfinished } = await app.ends();
    expect(unfinished).toMatchObject({ status: "ended", done: 4, problem: { message: "Your Claude allowance is used up." } });
    expect(result).toMatchObject({ status: "complete", done: 12 });
    expect(app.tested).toHaveLength(17);

    // The next whole one takes the place of both.
    givesOut = false;
    await app.start();
    const after = await app.ends();
    expect(after).toMatchObject({ unfinished: null, others: [] });
    expect(after.result!.at).toBeGreaterThan(result!.at);
  });

  test("goes on after an answer that the model only declines to judge itself", async () => {
    const app = await learnerWhoTests((isRight, n) => (n === 3 ? [{ message: "The model declined.", onlyThis: true }] : judgesWell(isRight)));
    await app.start();
    const { result } = await app.ends();
    expect(result).toMatchObject({ status: "complete", done: 12, brokenFormats: 0, mistakes: [{ problem: { message: "The model declined." } }] });
  });

  test("ends when the app is restarted, and can be done again", async () => {
    const app = await learnerWhoTests();
    await app.start();
    while ((await app.tests()).running!.done < 2) await seconds(0.5);
    await app.t.action(internal.carryOn.halt);
    expect(await app.tests()).toMatchObject({ running: null, unfinished: { status: "ended", done: 2, problem: { message: "The app was restarted." } } });
    await app.t.mutation(internal.carryOn.start);
    await app.start();
    expect((await app.ends()).result).toMatchObject({ done: 12 });
  });

  test("keeps the last result of each model and effort, with its date", async () => {
    const app = await learnerWhoTests();
    await app.start();
    await app.ends();
    await app.setEffort("high");
    expect(await app.tests()).toMatchObject({ result: null, others: [{ model: "claude-sonnet-5-6", effort: "low", at: expect.closeTo(NOW, -3) as number }] });
    await app.start();
    expect(await app.ends()).toMatchObject({ result: { effort: "high" }, others: [{ effort: "low" }] });
    await app.setEffort("low");
    expect(await app.tests()).toMatchObject({ result: { effort: "low", at: expect.closeTo(NOW, -3) as number }, others: [{ effort: "high" }] });
  });

  test("says that another version of the model has answered since", async () => {
    let version = "claude-sonnet-5-6-20261001";
    const app = await learnerWhoTests((isRight) => [...judgesWell(isRight), { model: version }]);
    await app.start();
    expect((await app.ends()).result).toMatchObject({ isOutdated: false });
    // Its provider didn't say which version that was.
    version = "claude-sonnet-5-6";
    await app.start();
    expect(await app.ends()).toMatchObject({ result: { isOutdated: false }, others: [] });
    version = "claude-sonnet-5-6-20261001";
    await app.start();
    await app.ends();
    version = "claude-sonnet-5-6-20270101";
    await app.start();
    const { result, others } = await app.ends();
    expect(result).toMatchObject({ isOutdated: false });
    expect(others).toMatchObject([{ isOutdated: true }]);
  });

  test("leaves the Thread, what the app knows of the Learner and how it's going as they were", async () => {
    const app = await learnerWhoTests(() => ACCEPTS);
    await app.says("Hi", [judged("other"), "Let's begin. Is N normal?", asks(1, "Is N normal in G?", "Yes.")]);
    const { concept } = (await app.t.run(({ db }) => db.get(app.thread)))!;
    const seen = async () => ({
      thread: await app.read(),
      model: await app.learner.query(api.learnerModel.get, { concept: concept! }),
      measures: await app.learner.action(api.measures.get, {}),
    });
    const before = await seen();
    await app.choose(OPUS);
    await app.start();
    expect((await app.ends()).result).toMatchObject({ done: 12 });
    expect(await seen()).toEqual(before);
  });

  test("works without a Project, and each Learner has their own", async () => {
    const app = await learnerWhoTests();
    const other = testing(app.t.withIdentity({ subject: "other" }));
    await other.start();
    await app.stop();
    expect((await app.tests()).running).toBeNull();
    expect((await other.ends()).result).toMatchObject({ done: 12 });
    expect(await app.tests()).toMatchObject({ result: null, others: [] });
  });

  test("tests a Project's own model in that Project", async () => {
    const app = await learnerWhoTests();
    const inProject = testing(app.learner, app.project);
    await inProject.choose(OPUS);
    await inProject.start();
    expect((await inProject.ends()).result).toMatchObject({ model: OPUS });
    expect(await app.tests()).toMatchObject({ result: null, short: null, others: [{ model: OPUS }] });
  });
});

describe("choosing a model for tutoring", () => {
  const settled = async (app: { tests: ReturnType<typeof testing>["tests"] }) => {
    for (let waited = 0; waited < 30; waited++) {
      const { short } = await app.tests();
      if (short && short.status !== "running") return short;
      await seconds(1);
    }
    throw new Error("The short test doesn't end.");
  };

  test("doesn't wait for its test with one wrong answer, which says how long it took", async () => {
    const app = await learnerWhoTests();
    await seconds(5);
    expect(app.tested).toEqual([]);

    await app.choose(OPUS);
    expect((await app.learner.query(api.modelSettings.get)).tutoring.model).toBe(OPUS);
    await seconds(0.1);
    expect((await app.tests()).short).toMatchObject({ model: OPUS, status: "running" });
    const short = await settled(app);
    expect(short).toMatchObject({ status: "complete", done: 1, wrongPassed: { count: 0, of: 1 }, mistakes: [] });
    expect(short.usualMs).toBeGreaterThanOrEqual(2000);
    expect(app.tested).toHaveLength(1);
    // It isn't the long one.
    expect(await app.tests()).toMatchObject({ result: null, others: [] });
  });

  test("tests a changed effort too, and only the last of several choices", async () => {
    const app = await learnerWhoTests();
    await app.choose(OPUS);
    await seconds(0.1);
    await app.setEffort("high");
    await seconds(0.1);
    expect(await settled(app)).toMatchObject({ model: OPUS, effort: "high", status: "complete" });
    await seconds(10);
    await app.setEffort("low");
    await seconds(0.1);
    expect(await settled(app)).toMatchObject({ model: OPUS, effort: "low" });
  });

  test("tests nothing for another job", async () => {
    const app = await learnerWhoTests();
    await app.learner.action(api.modelSettings.chooseModel, { job: "concept_map", model: OPUS });
    await app.learner.mutation(api.modelSettings.chooseEffort, { job: "concept_map", effort: "high" });
    await seconds(5);
    expect(app.tested).toEqual([]);
  });

  test.each<[string, Step[], object]>([
    ["passes the wrong answer", ACCEPTS, { status: "complete", mistakes: [{ misjudged: "passed" }] }],
    ["breaks the format", ["Not so."], { status: "complete", mistakes: [{ formatFault: "not_judged", reply: "Not so." }] }],
    ["takes it for no answer at all", [judged("other"), "Go on."], { status: "complete", mistakes: [{ misjudged: "not_an_answer" }] }],
    ["declines this one answer", [{ message: "The model declined.", onlyThis: true }], { status: "complete", mistakes: [{ problem: { message: "The model declined." } }] }],
    ["doesn't answer", [{ message: "This model isn't available on your plan." }], { status: "ended", done: 0, problem: { message: "This model isn't available on your plan." } }],
  ])("says what went wrong with a model that %s, which stays chosen", async (_, script, expected) => {
    const app = await learnerWhoTests((_, n) => (n === 1 ? script : REFUSES));
    await app.choose(OPUS);
    expect(await settled(app)).toMatchObject(expected);
    expect((await app.learner.query(api.modelSettings.get)).tutoring.model).toBe(OPUS);

    await app.learner.mutation(api.modelTests.repeatShort, {});
    expect(await settled(app)).toMatchObject({ status: "complete", mistakes: [] });
  });
});

describe("a new version", () => {
  test("of a model of Ollama's is told from what is installed", async () => {
    const app = await onOllama();
    const { start, ends } = testing(app.learner);
    await start();
    const { result } = await ends();
    const isNew = () => app.learner.action(api.modelTests.hasNewVersion, { test: result!._id });
    expect(await isNew()).toBe(false);
    app.state.models = app.state.models.map((one) => (one.name === "seer:4b" ? { ...one, digest: "ffff".padEnd(64, "0") } : one));
    expect(await isNew()).toBe(true);
    // It can't tell.
    app.state.isDown = true;
    expect(await isNew()).toBe(false);
  });

  test("of a free one is told from the names with their dates, whichever of them answered", async () => {
    const app = await onOpenRouter();
    await app.choose("tutoring", FREE_MODELS);
    const { start, ends } = testing(app.learner);
    await start();
    const { result } = await ends();
    expect(result).toMatchObject({ model: FREE_MODELS, done: 12 });
    // Which of them it was.
    expect(result!.exactModels).toHaveLength(1);
    expect(result!.exactModels[0]).toMatch(/^[a-z-]+\/.*-\d{8}$/);
    expect(await app.learner.action(api.modelTests.hasNewVersion, { test: result!._id })).toBe(false);
    app.state.isDown = true;
    expect(await app.learner.action(api.modelTests.hasNewVersion, { test: result!._id })).toBe(false);
  });
});
