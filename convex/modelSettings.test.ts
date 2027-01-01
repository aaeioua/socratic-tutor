import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, finds, ideal, learnerApp as learnerWithBook, outline, twoParts } from "../tests/chapterBook";
import type { Reply } from "../tests/chapterBook";
import { asks, fakeFetch, judged } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion } from "../tests/learnerInThread";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import { api } from "./_generated/api";
import type { ModelRequest } from "./model";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;
type Job = "tutoring" | "concept_map" | "reading";

const SONNET = "claude-sonnet-5-6";
const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-6";

const choose = (app: Pick<App, "learner">, job: Job, model: string) => app.learner.action(api.modelSettings.chooseModel, { job, model });
const setEffort = (app: Pick<App, "learner">, job: Job, effort: "low" | "medium" | "high" | "xhigh" | "max") =>
  app.learner.mutation(api.modelSettings.chooseEffort, { job, effort });
const settings = (app: Pick<App, "learner">) => app.learner.query(api.modelSettings.get);
const asked = ({ model, effort }: ModelRequest) => [model, effort];

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff]).buffer;
const PHOTO_READ = ['<photo n="1">\n$x = 2$\n</photo>'];

/** Which model and effort a photo is read with. */
async function photoRead(app: App) {
  app.willAnswer(PHOTO_READ);
  await app.learner.action(api.photos.read, { project: app.project, photos: [PHOTO] });
  return asked(app.requests.at(-1)!);
}

describe("an install that never changed anything", () => {
  test("shows the models and efforts that the app starts with", async () => {
    expect(await settings(await learnerInThread())).toMatchObject({
      tutoring: { model: SONNET, effort: "low" },
      concept_map: { model: SONNET, effort: "low" },
      reading: { model: HAIKU, effort: "high" },
    });
  });

  test("tutors, judges and reads photos as before", async () => {
    const app = await learnerWithQuestion();
    expect(asked(app.requests.at(-1)!)).toEqual([SONNET, "low"]);
    // The reply forgets to judge, so that is asked for apart.
    await app.says("Yes.", ["Right."], [judged("right")]);
    expect(app.requests.slice(-2).map(asked)).toEqual([[SONNET, "low"], [SONNET, "low"]]);
    expect(await photoRead(app)).toEqual([SONNET, "high"]);
  });
});

describe("the tutoring model", () => {
  test("holds from the next message in every Thread, with judging, and each reply and result keeps it", async () => {
    const app = await learnerWithQuestion();
    await choose(app, "tutoring", OPUS);
    await setEffort(app, "tutoring", "medium");
    await app.says("Er.", ["No. Is it normal?"], [judged("wrong")]);
    expect(app.requests.slice(-2).map(asked)).toEqual([[OPUS, "medium"], [OPUS, "medium"]]);

    await setEffort(app, "tutoring", "max");
    await app.says("Hm.", [judged("wrong"), "Not so. And now?", asks(1, "Is it?", "Yes.")]);
    expect(asked(app.requests.at(-1)!)).toEqual([OPUS, "max"]);

    expect((await app.log()).map(({ effort }) => effort)).toContain("medium");
    const replies = (await app.read()).filter(({ role }) => role === "tutor");
    for (const { _id: reply } of replies) await app.learner.mutation(api.flags.flag, { reply, reason: "not_helpful" });
    const kept = await Promise.all(replies.map(({ _id: reply }) => app.learner.query(api.flags.exported, { reply })));
    expect(kept.map(({ effort }) => effort)).toEqual(["low", "medium", "max"]);
  });

  test("stays the same until a reply has ended, also if the tutor looks something up meanwhile", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([2000, judged("other", { pages: "look_up" }), '<find>{"search": ["kernel"]}</find>'], ["Yes."], [judged("other")]);
    await app.send("And kernels?");
    await vi.advanceTimersByTimeAsync(1000);
    await choose(app, "tutoring", OPUS);
    await app.replyEnds();
    expect(app.requests.slice(1).map(asked)).toEqual([[SONNET, "low"], [SONNET, "low"], [SONNET, "low"]]);
  });

  test("is kept with a reply that was stopped", async () => {
    const app = await learnerInThread();
    await setEffort(app, "tutoring", "high");
    app.willAnswer(["So ", 5000, "it is."]);
    await app.send("Go on");
    await vi.advanceTimersByTimeAsync(1000);
    await app.stop();
    const reply = (await app.read()).at(-1)!._id;
    await app.learner.mutation(api.flags.flag, { reply, reason: "not_helpful" });
    expect(await app.learner.query(api.flags.exported, { reply })).toMatchObject({ model: "fake-1", effort: "high" });
  });

  test("reads photos at high effort, whatever is set for tutoring", async () => {
    const app = await learnerInThread();
    await choose(app, "tutoring", OPUS);
    await setEffort(app, "tutoring", "max");
    expect(await photoRead(app)).toEqual([OPUS, "high"]);
    await choose(app, "tutoring", "only-medium");
    expect(await photoRead(app)).toEqual(["only-medium", undefined]);
  });

  test("leaves photos to the model that reads pages if it can't read images, and is sent none", async () => {
    const app = await learnerInThread();
    await choose(app, "tutoring", "text-only");
    expect(await photoRead(app)).toEqual([HAIKU, "high"]);
    await app.saysWithPhoto("$x = 2$", [judged("other"), "I see."]);
    const [{ model, messages }] = app.requests.slice(-1) as [ModelRequest];
    expect(model).toBe("text-only");
    expect(messages.flatMap(({ images = [] }) => images)).toEqual([]);
  });
});

describe("a level of effort", () => {
  test("goes back to where the job starts when the model changes", async () => {
    const app = await learnerInThread();
    await setEffort(app, "tutoring", "max");
    await setEffort(app, "reading", "low");
    await choose(app, "tutoring", OPUS);
    await choose(app, "reading", OPUS);
    expect(await settings(app)).toMatchObject({ tutoring: { model: OPUS, effort: "low" }, reading: { model: OPUS, effort: "high" } });
  });

  test("that the new model lacks is left to the model's own default", async () => {
    const app = await learnerInThread();
    await choose(app, "tutoring", "only-medium");
    const { tutoring } = await settings(app);
    expect(tutoring).toMatchObject({ model: "only-medium", levels: ["medium"] });
    expect(tutoring.effort).toBeUndefined();
    await app.says("Hi", [judged("other"), "Hello."]);
    expect(asked(app.requests.at(-1)!)).toEqual(["only-medium", undefined]);

    await expect(setEffort(app, "tutoring", "high")).rejects.toMatchObject({ data: { code: "NO_SUCH_LEVEL" } });
    await setEffort(app, "tutoring", "medium");
    expect((await settings(app)).tutoring.effort).toBe("medium");
  });

  test("can't be set for a model that reports none", async () => {
    const app = await learnerInThread();
    await choose(app, "concept_map", "no-levels");
    expect((await settings(app)).concept_map.levels).toEqual([]);
    await expect(setEffort(app, "concept_map", "low")).rejects.toMatchObject({ data: { code: "NO_SUCH_LEVEL" } });
  });
});

describe("the models that are offered", () => {
  test("are those that are reported, and only one that reads images can read pages", async () => {
    const app = await learnerInThread();
    const offered = await app.learner.action(api.modelSettings.offered);
    expect(offered).toContainEqual({ model: "text-only", levels: ["low", "high"], readsImages: false });
    await expect(choose(app, "reading", "text-only")).rejects.toMatchObject({ data: { code: "NO_IMAGES" } });
    await expect(choose(app, "tutoring", "made-up")).rejects.toMatchObject({ data: { code: "NOT_OFFERED" } });
    expect(await settings(app)).toMatchObject({ tutoring: { model: SONNET }, reading: { model: HAIKU } });
  });

  test("are none where Claude Code isn't present", async () => {
    const app = await learnerInThread();
    vi.stubGlobal("fetch", fakeFetch(() => [], null, []));
    expect(await app.learner.action(api.modelSettings.offered)).toEqual([]);
    await expect(choose(app, "tutoring", OPUS)).rejects.toMatchObject({ data: { code: "NOT_OFFERED" } });
  });
});

describe("a Project's own models", () => {
  const chooseOwn = (app: App, job: Job, model: string) =>
    app.learner.action(api.modelSettings.chooseModel, { project: app.project, job, model });
  const setOwnEffort = (app: App, job: Job, effort: "low" | "max") =>
    app.learner.mutation(api.modelSettings.chooseEffort, { project: app.project, job, effort });
  const follow = (app: App, job: Job) => app.learner.mutation(api.modelSettings.follow, { project: app.project, job });
  const both = (app: App) => app.learner.query(api.modelSettings.getForProject, { project: app.project });

  test("are none at first, so it changes with the install", async () => {
    const app = await learnerInThread();
    expect(await both(app)).toMatchObject({ everyProject: { tutoring: { model: SONNET } }, project: {} });
    await choose(app, "tutoring", OPUS);
    expect(await both(app)).toMatchObject({ everyProject: { tutoring: { model: OPUS } }, project: {} });
    await app.says("Hi", [judged("other"), "Hello."]);
    expect(asked(app.requests.at(-1)!)).toEqual([OPUS, "low"]);
  });

  test("hold from its next message and for its photos, whatever the install changes to, until it follows again", async () => {
    const app = await learnerWithQuestion();
    await chooseOwn(app, "tutoring", OPUS);
    await setOwnEffort(app, "tutoring", "max");
    await choose(app, "tutoring", HAIKU);
    expect(await both(app)).toMatchObject({ everyProject: { tutoring: { model: HAIKU } }, project: { tutoring: { model: OPUS, effort: "max" } } });
    await app.says("Er.", ["No. Is it normal?"], [judged("wrong")]);
    expect(app.requests.slice(-2).map(asked)).toEqual([[OPUS, "max"], [OPUS, "max"]]);
    expect(await photoRead(app)).toEqual([OPUS, "high"]);

    await follow(app, "tutoring");
    expect((await both(app)).project).toEqual({});
    await app.says("Hm.", [judged("wrong"), "Not so."]);
    expect(asked(app.requests.at(-1)!)).toEqual([HAIKU, "low"]);
  });

  test("can be the same as the install's now, and then stay when that changes", async () => {
    const app = await learnerInThread();
    await chooseOwn(app, "tutoring", SONNET);
    await choose(app, "tutoring", OPUS);
    await app.says("Hi", [judged("other"), "Hello."]);
    expect(asked(app.requests.at(-1)!)).toEqual([SONNET, "low"]);
  });

  test("begin with the install's model if only the effort is changed, and each job is set by itself", async () => {
    const app = await learnerInThread();
    await choose(app, "concept_map", OPUS);
    await setOwnEffort(app, "concept_map", "max");
    await choose(app, "concept_map", HAIKU);
    const { project } = await both(app);
    expect(project).toMatchObject({ concept_map: { model: OPUS, effort: "max" } });
    expect(Object.keys(project)).toEqual(["concept_map"]);
  });

  test("decide who reads photos if its model for tutoring can't read images", async () => {
    const app = await learnerInThread();
    await chooseOwn(app, "tutoring", "text-only");
    await chooseOwn(app, "reading", OPUS);
    expect(await photoRead(app)).toEqual([OPUS, "high"]);
    await expect(chooseOwn(app, "reading", "text-only")).rejects.toMatchObject({ data: { code: "NO_IMAGES" } });
  });

  test("are for this Project alone, and nobody else can see or change them", async () => {
    const app = await learnerInThread();
    const other = await app.t.run((ctx) => ctx.db.insert("projects", { owner: "learner", name: "Topology" }));
    await chooseOwn(app, "tutoring", OPUS);
    expect((await app.learner.query(api.modelSettings.getForProject, { project: other })).project).toEqual({});
    expect((await settings(app)).tutoring.model).toBe(SONNET);

    const [stranger, { project }] = [app.t.withIdentity({ subject: "stranger" }), app];
    const refused = { data: { code: "NO_PROJECT" } };
    await expect(stranger.query(api.modelSettings.getForProject, { project })).rejects.toMatchObject(refused);
    await expect(stranger.action(api.modelSettings.chooseModel, { project, job: "tutoring", model: HAIKU })).rejects.toMatchObject(refused);
    await expect(stranger.mutation(api.modelSettings.chooseEffort, { project, job: "tutoring", effort: "low" })).rejects.toMatchObject(refused);
    await expect(stranger.mutation(api.modelSettings.follow, { project, job: "tutoring" })).rejects.toMatchObject(refused);
    await expect(stranger.action(api.photos.read, { project, photos: [PHOTO] })).rejects.toMatchObject(refused);
    await expect(app.t.mutation(api.modelSettings.follow, { project, job: "tutoring" })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  });
});

test("the settings are the Learner's own, and only for who has signed in", async () => {
  const app = await learnerInThread();
  await choose(app, "tutoring", OPUS);
  expect((await app.t.withIdentity({ subject: "stranger" }).query(api.modelSettings.get)).tutoring.model).toBe(SONNET);
  const refused = { data: { code: "NOT_SIGNED_IN" } };
  await expect(app.t.query(api.modelSettings.get)).rejects.toMatchObject(refused);
  await expect(app.t.action(api.modelSettings.offered)).rejects.toMatchObject(refused);
  await expect(app.t.action(api.modelSettings.chooseModel, { job: "tutoring", model: OPUS })).rejects.toMatchObject(refused);
  await expect(app.t.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "max" })).rejects.toMatchObject(refused);
});

test("a book's Chapters, Concepts and pages are done with their own models, and a change holds for work that hasn't begun", async () => {
  const app = learnerWithBook();
  // Each page has a formula, so that it has to be read.
  const pages = Array.from({ length: 12 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }]);
  const { source, groups } = await app.withBook(makePdf(pages, { outline }));
  await choose(app, "concept_map", OPUS);
  await setEffort(app, "concept_map", "medium");
  await choose(app, "reading", SONNET);
  await setEffort(app, "reading", "xhigh");

  const requests: ModelRequest[] = [];
  vi.stubGlobal("fetch", fakeFetch((request) => {
    requests.push(request);
    return request.job === "concept_map" ? [{ message: "Busy.", until: Date.now() + 24 * 60 * 60_000 }] : ["A formula, $x^2 + y^2 = z^2$, and some words around it."];
  }));
  await app.start(groups);
  const read = () => app.until(() => app.learner.query(api.pages.reading, { source }), ({ progress }) => progress === null && requests.some(({ job }) => job !== "concept_map"));
  await read();
  expect(requests.filter(({ job }) => job === "concept_map").map(asked)).toEqual([[OPUS, "medium"]]);
  expect(new Set(requests.filter(({ job }) => job === "reading").map((one) => asked(one).join(" ")))).toEqual(new Set([`${SONNET} xhigh`]));

  // The model for tutoring reads pages again too, at high effort, though tutoring runs at low.
  requests.length = 0;
  await choose(app, "tutoring", OPUS);
  await app.learner.mutation(api.pages.readAgain, { source, n: 1, stronger: true });
  await read();
  expect(requests.filter(({ job }) => job !== "tutoring").map(asked)).toEqual([[OPUS, "high"]]);
});

test("a Chapter's Concepts and their Parts come from one model, though the Learner changes it in between", async () => {
  const app = learnerWithBook();
  const { rings } = await app.withBook();
  const requests: ModelRequest[] = [];
  const kept = (reply: Reply, wait: number): Reply => (request) => {
    requests.push(request);
    return [wait, ...(typeof reply === "function" ? reply(request) : reply)];
  };
  app.answerWith(kept(finds([definition, ideal]), 5000), kept(twoParts, 0));
  await app.start(rings);
  await app.until(async () => requests.length, (asked) => asked === 1);
  await choose(app, "concept_map", OPUS);
  await app.until(async () => requests.length, (asked) => asked === 2);
  expect(requests.map(asked)).toEqual([[SONNET, "low"], [SONNET, "low"]]);
});
