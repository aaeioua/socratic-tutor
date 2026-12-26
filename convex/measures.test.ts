import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const ON_SECOND = asks(2, "Is a kernel normal?", "Always.");
const SMALLER = asks(1, "How many cosets has N?", "Two.");
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

type App = Awaited<ReturnType<typeof learnerInThread>>;
const measures = ({ learner }: App) => learner.action(api.measures.get);

test("before anything is answered, there is nothing to count", async () => {
  const none = { count: 0, of: 0 };
  expect(await measures(await learnerWithQuestion())).toEqual({
    passedAfterExplanation: none,
    justTellMe: none,
    limitReached: none,
    withdrawn: none,
  });
});

test("Just tell me counts by the button and typed, also for a question that was missed before", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  expect((await measures(app)).justTellMe).toEqual({ count: 1, of: 1 });

  await app.says("Ask me again", reply("other", ON_FIRST));
  await app.says("No.", reply("wrong", SMALLER));
  expect((await measures(app)).justTellMe).toEqual({ count: 1, of: 1 });
  await app.says("I give up, what is it?", reply("wants_answer"));
  expect((await measures(app)).justTellMe).toEqual({ count: 2, of: 2 });

  await app.says("Another", reply("other", ON_SECOND));
  await app.says("Always.", reply("right"));
  expect((await measures(app)).justTellMe).toEqual({ count: 2, of: 3 });
  expect((await measures(app)).limitReached).toEqual({ count: 0, of: 3 });
});

test("Just tell me with no question open isn't counted", async () => {
  const app = await learnerInThread();
  await app.says("Just tell me", reply("wants_answer"));
  expect((await measures(app)).justTellMe).toEqual({ count: 0, of: 0 });
});

test.each(["wrong", "partial"] as const)("the limit is reached with the third reply that is %s", async (kind) => {
  const app = await learnerWithQuestion();
  await app.says("One.", reply(kind, SMALLER));
  await app.says("Two.", reply(kind, SMALLER));
  expect((await measures(app)).limitReached).toEqual({ count: 0, of: 0 });
  await app.says("Three.", reply(kind, ON_FIRST));

  expect(await measures(app)).toMatchObject({ limitReached: { count: 1, of: 1 }, justTellMe: { count: 0, of: 1 } });
});

test("the next question after a full explanation is passed only without a hint", async () => {
  const app = await learnerWithQuestion();
  const after = async () => (await measures(app)).passedAfterExplanation;
  await app.says("Just tell me", reply("wants_answer", ON_FIRST));
  expect(await after()).toEqual({ count: 0, of: 0 });
  await app.says("Again", reply("other", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right", ON_FIRST));
  expect(await after()).toEqual({ count: 1, of: 1 });
  // Only the next one.
  await app.says("Yes.", reply("right", ON_FIRST));
  expect(await after()).toEqual({ count: 1, of: 1 });

  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Again", reply("other", ON_FIRST));
  await app.says("Half.", reply("partial", SMALLER));
  await app.says("Two.", reply("right"));
  expect(await after()).toEqual({ count: 1, of: 2 });
});

test("a miss after the limit is a question not passed, and one on another Part doesn't matter", async () => {
  const app = await learnerWithQuestion();
  for (const text of ["One.", "Two."]) await app.says(text, reply("wrong", SMALLER));
  await app.says("Three.", reply("wrong", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  expect((await measures(app)).passedAfterExplanation).toEqual({ count: 0, of: 0 });

  await app.says("No.", reply("wrong"));
  expect((await measures(app)).passedAfterExplanation).toEqual({ count: 0, of: 1 });
});

test("a result withdrawn as misjudged counts as that, and no longer as the answer after an explanation", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Again", reply("other", ON_FIRST));
  await app.says("Yes, as its index is 2.", reply("wrong", SMALLER));
  expect(await measures(app)).toMatchObject({
    passedAfterExplanation: { count: 0, of: 1 },
    withdrawn: { count: 0, of: 2 },
  });

  await app.says("But that is right!", [judged("pushback", { misjudged: true }), "You are right."]);

  expect(await measures(app)).toMatchObject({
    passedAfterExplanation: { count: 0, of: 0 },
    withdrawn: { count: 1, of: 2 },
  });
});

test("the log tells an answer straight after an explanation from one after a hint", async () => {
  const app = await learnerWithQuestion();
  await app.says("Never met it.", reply("dont_know"));
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Er.", reply("partial", asks(2, "What does a kernel hold?", "What goes to e.")));
  await app.says("What goes to e.", reply("right"));

  const results = (await app.log()).filter(({ type }) => type === "result");
  expect(results.map(({ outcome, justTaught, helped }) => ({ outcome, justTaught, helped }))).toEqual([
    { outcome: "miss", justTaught: false, helped: false },
    { outcome: "not_counted", justTaught: true, helped: false },
    { outcome: "not_counted", justTaught: false, helped: true },
  ]);
});

test("every Project counts, and a deleted Thread still does", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  // The same Concept in another Project, with a question of its own open.
  const other = await app.t.run(async ({ db }) => {
    const project = await db.insert("projects", { owner: "learner", name: "Topology" });
    const { _id, _creationTime, ...concept } = (await db.query("concepts").first())!;
    const parts = concept.parts.map(({ id, text }) => ({ id: `other-${id}`, text }));
    const about = { owner: "learner", project, title: "Open sets", lead: "learner", usedAt: 0 } as const;
    return await db.insert("threads", { ...about, concept: await db.insert("concepts", { ...concept, project, parts }) });
  });
  app.willAnswer([judged("other"), "Is it?", ON_FIRST], reply("right"));
  for (const text of ["Hi", "Yes."]) {
    await app.learner.mutation(api.messages.send, { thread: other, text });
    await vi.advanceTimersByTimeAsync(3000);
  }
  const before = await measures(app);
  expect(before).toMatchObject({ justTellMe: { count: 1, of: 2 }, withdrawn: { count: 0, of: 2 } });

  await app.t.run(async ({ db }) => {
    for (const { _id } of await db.query("messages").collect()) await db.delete(_id);
    for (const { _id } of await db.query("threads").collect()) await db.delete(_id);
  });
  expect(await measures(app)).toEqual(before);
});

test("answers from before this version count only as results", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Again", reply("other", ON_FIRST));
  await app.says("Yes.", reply("right"));
  await app.t.run(async ({ db }) => {
    for (const { _id, entry } of await db.query("log").collect()) {
      if (entry.type === "ending") await db.delete(_id);
      if (entry.type === "result") await db.patch(_id, { entry: { ...entry, justTaught: undefined, helped: undefined } });
    }
  });

  const none = { count: 0, of: 0 };
  expect(await measures(app)).toEqual({
    passedAfterExplanation: none,
    justTellMe: none,
    limitReached: none,
    withdrawn: { count: 0, of: 2 },
  });
});

test("a Project deleted while the count goes on has nothing in it", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  const { project } = app;
  await app.learner.mutation(api.projects.remove, { project });
  expect(await app.t.query(internal.measures.someOfLog, { project, cursor: null })).toEqual({ entries: [], next: null });
});

test("a log too long to read at once is counted whole", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  await app.t.run(async ({ db }) => {
    const { _id, _creationTime, ...ending } = (await db.query("log").collect()).find(({ entry }) => entry.type === "ending")!;
    for (let i = 0; i < 1200; i++) await db.insert("log", ending);
  });
  expect((await measures(app)).justTellMe).toEqual({ count: 1201, of: 1201 });
});
