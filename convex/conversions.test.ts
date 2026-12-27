// What the app gets from records of older versions, once they are converted.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerWithQuestion } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import type { Kind } from "./policy";

// As while a conversion runs, so that records can be made as an older version left them.
vi.mock(import("./tableCheck"), () => ({ tableCheck: false }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerWithQuestion>>;
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

/** A record's fields without these. */
const without = <One extends object>(record: One, ...fields: string[]) =>
  Object.fromEntries(Object.entries(record).filter(([field]) => !fields.includes(field))) as One;

/** Takes out what version 1 didn't keep. */
const asVersion1 = (app: App) =>
  app.t.run(async ({ db }) => {
    for (const { _id, _creationTime, entry, ...record } of await db.query("log").take(100)) {
      await db.replace(_id, { ...record, entry: without(entry, "questionId", "answerFrom") });
    }
    const old = (open: Doc<"threads">["openQuestion"]) => open && without(open, "id", "answerFrom");
    for (const { _id, _creationTime, openQuestion, before, ...thread } of await db.query("threads").take(100)) {
      await db.replace(_id, {
        ...thread,
        openQuestion: old(openQuestion),
        before: before && { ...before, openQuestion: old(before.openQuestion) },
      });
    }
    for (const { _id, questions } of await db.query("restarts").take(100)) {
      await db.patch(_id, { questions: questions.map((one) => without(one, "questionId")) });
    }
  });

const convert = async (app: App) => {
  await asVersion1(app);
  await app.t.action(internal.convert.run);
};

const misread = async (app: App) => {
  const { _id } = (await app.read()).find(({ result }) => result)!;
  await app.learner.mutation(api.messages.photoWasMisread, { reply: _id });
};

test.each([0, 1, 2])("an old result still says that a photo came with message %i of its answer", async (withPhoto) => {
  const app = await learnerWithQuestion();
  const says = (i: number, text: string, answer: Step[]) => (i === withPhoto ? app.saysWithPhoto(text, answer) : app.says(text, answer));
  await says(0, "[?], so yes.", reply("unreadable"));
  await says(1, "Index 2", reply("right_no_reason"));
  // An aside with the same words is no part of it.
  await app.says("Index 2", reply("asks_fact"));
  await says(2, "Its cosets agree.", reply("right"));

  await convert(app);

  expect((await app.read()).at(-1)!.result).toMatchObject({ hadPhoto: true });
});

test("an answer that was waiting for its reason keeps its messages", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("Yes.", reply("right_no_reason"));

  await convert(app);
  await app.says("Its cosets agree.", reply("right"));

  expect((await app.read()).at(-1)!.result).toMatchObject({ hadPhoto: true });
});

test("an old open question and its results are still of one another", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("No.", reply("wrong", asks(1, "How many cosets has N?", "Two.")));

  await convert(app);
  await misread(app);
  await app.says("Two.", reply("right"));

  expect((await app.details()).parts[0]!.results).toMatchObject([
    { answer: "No.", withdrawn: true },
    { answer: "Two.", outcome: "not_counted" },
  ]);
});

test("a result whose Thread was deleted keeps its place in the Concept", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right"));
  const { _id: concept } = await app.concept();
  await app.learner.mutation(api.threads.remove, { thread: app.thread });
  await app.t.finishAllScheduledFunctions(vi.runAllTimers);

  await convert(app);

  const { parts } = await app.learner.query(api.learnerModel.get, { concept });
  expect(parts[0]).toMatchObject({ state: "passed" });
});

test.each([false, true])("a list from before a restart still loses how a withdrawn question went, also if another Thread asked the same: %s", async (isAskedElsewhere) => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong"));
  const size = () => app.requests.at(-1)!.messages.map(({ text }) => text).join("\n");
  const untilRestart = async () => {
    for (let i = 0; i < 40; i++) {
      const before = size().length;
      await app.says(`Message ${i}.`, [judged("other"), `Reply. ${"So it goes. ".repeat(750)}`]);
      if (size().length < before) return size();
    }
    throw new Error("The model was never started again.");
  };
  expect(await untilRestart()).toMatch(/Is N normal in G\? \(.*wrong.*\)/);

  if (isAskedElsewhere) {
    const first = app.thread;
    const { _id: concept } = await app.concept();
    app.thread = await app.learner.mutation(api.threads.workOn, { concept });
    await app.says("Hi", [judged("other"), "And this?", asks(2, "Is N normal in G?", "Yes.")]);
    await app.says("Yes.", reply("right"));
    app.thread = first;
  }

  await convert(app);
  await app.says("I was right!", [judged("pushback", { misjudged: true, misjudgedAnswer: "No" }), "You were."]);

  const sent = await untilRestart();
  expect(sent).toContain("Is N normal in G?");
  expect(sent).not.toMatch(/Is N normal in G\? \(.*wrong.*\)/);
});
