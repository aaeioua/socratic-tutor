import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Kind } from "./policy";
import { dayIn } from "./reviewDates";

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

const none = { count: 0, of: 0 };
const NO_REVIEWS = {
  firstReviews: { ...none, verdict: "too_early" },
  laterReviews: [{ gap: 30, ...none }, { gap: 90, ...none }, { gap: 180, ...none }],
};

test("before anything is answered, there is nothing to count", async () => {
  expect(await measures(await learnerWithQuestion())).toEqual({
    ...NO_REVIEWS,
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

  expect(await measures(app)).toEqual({
    ...NO_REVIEWS,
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

const comesOn = (day: string) => vi.setSystemTime(new Date(`${day}T12:00Z`));
const first = async (app: App) => {
  const { count, of } = (await measures(app)).firstReviews;
  return [count, of];
};
const later = async (app: App) => (await measures(app)).laterReviews.map(({ gap, count, of }) => [gap, count, of]);

/** A Learner who mastered a Concept on 1 January, with a question on its first Part open. Both Parts are Due on the 8th. */
async function learnerWhoMastered() {
  comesOn("2027-01-01");
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes.", reply("right", ON_FIRST));
  expect((await app.details()).status).toBe("mastered");
  return app;
}

test("an answer in ordinary tutoring is a first Review once the Part is Due, and then one of the later gaps", async () => {
  const app = await learnerWhoMastered();
  comesOn("2027-01-07");
  await app.says("Yes.", reply("right", ON_SECOND));
  expect(await first(app)).toEqual([0, 0]);

  comesOn("2027-01-08");
  await app.says("Always.", reply("right", ON_FIRST));
  expect(await first(app)).toEqual([1, 1]);
  // The early answer began the gap of the first Part again.
  comesOn("2027-01-14");
  await app.says("Yes.", reply("right", ON_SECOND));
  expect(await first(app)).toEqual([2, 2]);
  expect(await later(app)).toEqual([[30, 0, 0], [90, 0, 0], [180, 0, 0]]);

  comesOn("2027-02-07");
  await app.says("Always.", reply("right", ON_SECOND));
  comesOn("2027-05-08");
  await app.says("Never.", reply("wrong"));
  expect(await first(app)).toEqual([2, 2]);
  expect(await later(app)).toEqual([[30, 1, 1], [90, 0, 1], [180, 0, 0]]);
});

test("an answer in a Review counts the same, also once its Thread is deleted", async () => {
  const app = await learnerWhoMastered();
  comesOn("2027-01-08");
  const { learner, project } = app;
  app.willAnswer(reply("other", ON_FIRST));
  const thread = await learner.mutation(api.reviews.begin, { project, today: dayIn("UTC")(Date.now()) });
  app.thread = thread;
  await app.replyEnds();
  await app.says("Yes, its index is 2.", reply("right"));
  expect(await first(app)).toEqual([1, 1]);

  await learner.mutation(api.threads.remove, { thread });
  await vi.advanceTimersByTimeAsync(3000);
  expect(await first(app)).toEqual([1, 1]);
});

test("a result withdrawn as misjudged is no first Review, and neither is one that isn't counted", async () => {
  const app = await learnerWhoMastered();
  comesOn("2027-01-08");
  await app.says("Yes, as its index is 2.", reply("wrong", SMALLER));
  expect(await first(app)).toEqual([0, 1]);
  await app.says("But that is right!", [judged("pushback", { misjudged: true }), "You are right."]);
  expect(await first(app)).toEqual([0, 0]);

  await app.says("Another", reply("other", ON_SECOND));
  await app.says("Mostly.", reply("partial", asks(2, "What does a kernel hold?", "What goes to e.")));
  await app.says("What goes to e.", reply("right"));
  expect((await app.outcomes()).at(-1)).toEqual(["right", "not_counted"]);
  expect(await first(app)).toEqual([0, 0]);
});

test("an answer is early or not by the Learner's calendar", async () => {
  const app = await learnerWhoMastered();
  vi.setSystemTime(new Date("2027-01-08T05:00Z"));
  await app.says("Yes.", reply("right"));
  expect(await first(app)).toEqual([1, 1]);
  // In Auckland, the Concept was mastered on the 2nd, so the Part is Due on the 9th.
  await app.learner.mutation(api.settings.reportTimeZone, { timeZone: "Pacific/Auckland" });
  expect(await first(app)).toEqual([0, 0]);
});
