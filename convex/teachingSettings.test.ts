import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { FunctionArgs } from "convex/server";
import { asks, judged } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;
type Change = Omit<FunctionArgs<typeof api.teachingSettings.change>, "project">;

const DEFAULTS = { explainAfter: 3, asksReasons: true, leadsNewThread: "learner" };
const SMALLER = asks(1, "How many cosets has N?", "Two.");
const ANOTHER = asks(1, "Is a kernel normal?", "Always.");

const changeForAll = (app: App, change: Change) => app.learner.mutation(api.teachingSettings.change, change);
const changeForProject = (app: App, change: Change) =>
  app.learner.mutation(api.teachingSettings.change, { project: app.project, ...change });
const settings = (app: App) => app.learner.query(api.teachingSettings.get, { project: app.project });
/** What the last message told the tutor to do if it is judged so. */
const told = (app: App, kind: Kind) =>
  new RegExp(`^${kind}: (.*)$`, "m").exec(app.requests.at(-1)!.messages.at(-1)!.text)![1]!;

describe("the settings", () => {
  test("start as the app has them, and a Project follows those for every Project", async () => {
    const app = await learnerInThread();
    expect(await settings(app)).toEqual({ everyProject: DEFAULTS, project: {} });

    await changeForAll(app, { explainAfter: 5, leadsNewThread: "tutor" });
    expect(await settings(app)).toEqual({ everyProject: { ...DEFAULTS, explainAfter: 5, leadsNewThread: "tutor" }, project: {} });
  });

  test("are a Project's own once changed there, until it follows again", async () => {
    const app = await learnerInThread();
    await changeForProject(app, { explainAfter: "asked", asksReasons: false });
    await changeForAll(app, { explainAfter: 1 });
    expect(await settings(app)).toEqual({
      everyProject: { ...DEFAULTS, explainAfter: 1 },
      project: { explainAfter: "asked", asksReasons: false },
    });

    await changeForProject(app, { explainAfter: null });
    expect((await settings(app)).project).toEqual({ asksReasons: false });
  });

  test("of another owner can't be read or changed", async () => {
    const app = await learnerInThread();
    const stranger = app.t.withIdentity({ subject: "stranger" });
    const refused = { data: { code: "NO_PROJECT" } };
    await expect(stranger.query(api.teachingSettings.get, { project: app.project })).rejects.toMatchObject(refused);
    await expect(
      stranger.mutation(api.teachingSettings.change, { project: app.project, asksReasons: false }),
    ).rejects.toMatchObject(refused);

    await stranger.mutation(api.teachingSettings.change, { asksReasons: false });
    expect(await settings(app)).toEqual({ everyProject: DEFAULTS, project: {} });
  });
});

describe("a change partway through a question", () => {
  const WRONG = [judged("wrong"), "No. How many cosets?", SMALLER];

  test("to a lower number counts the failed replies so far", async () => {
    const app = await learnerWithQuestion();
    await app.says("Er.", WRONG);
    expect(told(app, "wrong")).not.toContain("Explain the full answer");

    await changeForProject(app, { explainAfter: 2 });
    await app.says("Three.", [judged("wrong"), "It is so. And a kernel?", ANOTHER]);
    expect(told(app, "wrong")).toContain("Explain the full answer");

    // The explanation closed the first question, so an answer to the new one comes straight after it.
    await app.says("Always.", [judged("right"), "Yes."]);
    expect(await app.outcomes()).toEqual([["wrong", "miss"], ["right", "not_counted"]]);
  });

  test("to only when asked has the hints go on, until they ask", async () => {
    const app = await learnerWithQuestion();
    await changeForAll(app, { explainAfter: "asked" });
    for (let i = 0; i < 6; i++) await app.says("Er.", WRONG);
    expect(told(app, "wrong")).not.toContain("Explain the full answer");
    expect(told(app, "wrong")).toContain("a new small question");
    expect(await app.isAsking()).toBe(true);

    await app.says("Just tell me", [judged("wants_answer"), "Two."]);
    expect(told(app, "wants_answer")).toContain("Give the full answer now");
    expect(await app.isAsking()).toBe(false);
  });

  test("while the reply is being written is for the message after it", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("right_no_reason"), 2000, "Why?"]);
    await app.send("Yes.");
    await changeForAll(app, { asksReasons: false });
    await app.replyEnds();

    // The tutor was told to ask for the reason, so it waits for that.
    expect(await app.isAsking()).toBe(true);
    expect(await app.outcomes()).toEqual([]);
    await app.says("Its index is 2.", [judged("right"), "Yes."]);
    expect(await app.outcomes()).toEqual([["right", "pass"]]);
  });

  test("holds in every Thread of the Project, until that follows the others again", async () => {
    const app = await learnerInThread();
    const other = await app.t.run(async (ctx) => {
      const { _id: _thread, _creationTime, ...same } = (await ctx.db.get(app.thread))!;
      return await ctx.db.insert("threads", same);
    });
    await changeForProject(app, { asksReasons: false });
    await app.says("Hi", [judged("other"), "Is N normal?", ANOTHER]);
    await app.says("Yes.", [judged("right_no_reason"), "Yes, as its index is 2."]);
    expect(told(app, "right_no_reason")).toContain("give the reason yourself");
    expect(await app.outcomes()).toEqual([["right_no_reason", "not_counted"]]);

    app.thread = other;
    await app.says("Hi", [judged("other"), "Is N normal?", ANOTHER]);
    await app.says("Yes.", [judged("other"), "Go on."]);
    expect(told(app, "right_no_reason")).toContain("give the reason yourself");

    await changeForProject(app, { asksReasons: null });
    await app.says("Yes.", [judged("other"), "Go on."]);
    expect(told(app, "right_no_reason")).toContain("ask for the reason");
  });
});

describe("who leads a new Thread", () => {
  const leadIn = async (app: App, thread: App["thread"]) => (await app.learner.query(api.threads.get, { thread })).lead;

  test("is as set, however the Thread is begun, and those there are keep theirs", async () => {
    const app = await learnerInThread();
    const { concept, chapter } = await app.t.run(async (ctx) => {
      const { _id: concept } = (await ctx.db.query("concepts").first())!;
      const { _id, _creationTime, ...same } = (await ctx.db.query("chapters").first())!;
      return { concept, chapter: await ctx.db.insert("chapters", { ...same, n: 1, title: "Not begun" }) };
    });
    const begin = async () => {
      app.willAnswer([judged("other"), "Hello."]);
      const written = await app.learner.mutation(api.threads.start, { project: app.project, text: "Hi" });
      await vi.advanceTimersByTimeAsync(1000);
      return [written, await app.learner.mutation(api.threads.workOn, { concept })];
    };
    const before = await begin();

    await changeForAll(app, { leadsNewThread: "tutor" });
    const started = await app.learner.mutation(api.chapters.start, { chapter });
    for (const thread of [...(await begin()), started]) expect(await leadIn(app, thread)).toBe("tutor");
    for (const thread of [...before, app.thread]) expect(await leadIn(app, thread)).toBe("learner");

    await changeForProject(app, { leadsNewThread: "learner" });
    for (const thread of await begin()) expect(await leadIn(app, thread)).toBe("learner");

    // The Chapter has its Thread, and the switch above it still works.
    expect(await app.learner.mutation(api.chapters.start, { chapter })).toBe(started);
    expect(await leadIn(app, started)).toBe("tutor");
    await app.learner.mutation(api.threads.setLead, { thread: started, lead: "learner" });
    expect(await leadIn(app, started)).toBe("learner");
  });
});
