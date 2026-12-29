import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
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
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

/** A Learner who has mastered the Concept with three passes. */
async function learnerWhoMastered() {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right"));
  return app;
}

test("answers take a Concept from not started to mastered, and no other with it", async () => {
  const app = await learnerInThread({ lead: "tutor" });
  await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);
  const { _id: concept } = await app.concept();
  const statuses: unknown[] = [];
  const note = async () => statuses.push((await app.statuses()).map(([, status]) => status));

  await note();
  await app.says("Hi", [judged("other"), "Is N normal?", asks(1, "Is N normal?", "Yes.")]);
  await note();
  await app.says("Yes.", reply("right", ON_SECOND));
  await note();
  await app.says("Always.", reply("right", ON_FIRST));
  await note();
  await app.says("Yes, its index is 2.", reply("right"));
  await note();

  expect(statuses).toEqual([
    ["not_started", "not_started"],
    ["not_started", "not_started"],
    ["learning", "not_started"],
    ["learning", "not_started"],
    ["mastered", "not_started"],
  ]);
  const { status, estimate, counted } = await app.learner.query(api.learnerModel.get, { concept });
  expect(status).toBe("mastered");
  expect(estimate).toBeCloseTo(0.97, 2);
  expect(counted).toBe(3);
});

test("a miss after mastery returns the Concept to learning until that Part is passed again", async () => {
  const app = await learnerWhoMastered();
  await app.says("Another one?", reply("other", ON_SECOND));

  await app.says("Never.", reply("wrong", asks(2, "What does a kernel hold?", "What goes to e.")));
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
  expect((await app.concept()).parts.map(({ state }) => state)).toEqual(["passed", "shaky"]);

  // It gives no second result, so a fresh question follows.
  await app.says("What goes to e.", reply("right", ON_SECOND));
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
  await app.says("Always.", reply("right"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);
});

test("the tutor is told to ask again about the Part from longest ago, until the Concept is mastered", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right"));

  const rows = app.requests.slice(1).map(({ messages }) => /^right: .*$/m.exec(messages.at(-1)!.text)?.[0]);
  expect(rows[0]).toMatch(/ask one question on part 2\.$/);
  expect(rows[1]).toMatch(/ask one question on part 1\. They have passed it before/);
  expect(rows[2]).toMatch(/mastered this Concept/);
});

test("a Part explained in this Thread is told to the tutor as explained, until it is passed", async () => {
  const app = await learnerWithQuestion();
  await app.says("Never met it.", reply("dont_know", ON_FIRST));
  await app.says("Yes.", reply("right"));
  await app.says("Ask me again", reply("other", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right"));
  await app.says("Thanks", reply("other"));

  const states = app.requests.slice(1).map(({ messages }) => /^1\. what it says \((.*)\)$/m.exec(messages.at(-1)!.text)?.[1]);
  const explained = "explained, but not passed since";
  expect(states).toEqual(["not asked about yet", explained, explained, explained, "passed"]);
});

test("a judged answer has its result and Part with it, and any other message has none", async () => {
  const app = await learnerWithQuestion();
  await app.says("What is a coset?", reply("asks_fact"));
  await app.says("No.", reply("wrong", ON_FIRST));
  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Ask me about kernels", reply("other", ON_SECOND));
  await app.says("Just tell me", reply("wants_answer"));

  const { _id: concept } = await app.concept();
  const results = (await app.read()).filter(({ role }) => role === "tutor").map(({ result }) => result);
  expect(results).toEqual([
    undefined,
    undefined,
    { concept, part: "what it says", outcome: "miss" },
    undefined,
    undefined,
    { concept, part: "why kernels are normal", outcome: "not_counted" },
  ]);
});

test("a Concept's details have the answers behind each Part, also those not counted", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.says("Er, half.", reply("partial", asks(1, "How many cosets has N?", "Two.")));
  await app.says("Two.", reply("right", ON_FIRST));
  await seconds(60);
  await app.says("Yes, its index is 2.", reply("right", ON_SECOND));

  const { status, estimate, counted, parts } = await app.details();

  expect(status).toBe("learning");
  expect(estimate).toBeCloseTo(0.58, 2);
  expect(counted).toBe(1);
  expect(parts).toMatchObject([
    {
      text: "what it says",
      state: "passed",
      results: [
        { root: "Is N normal in G?", question: "How many cosets has N?", answer: "Two.", kind: "right", outcome: "not_counted" },
        { question: "Is A3 normal in S3?", answer: "Yes, its index is 2.", kind: "right", outcome: "pass" },
      ],
    },
    { text: "why kernels are normal", state: "untouched", results: [] },
  ]);
  const [first, second] = parts[0]!.results;
  expect(second!.at - first!.at).toBeGreaterThan(60_000);
});

test("every saved status can be worked out from the log again", async () => {
  const app = await learnerWhoMastered();
  for (let i = 0; i < 60; i++) await app.addConcept(`Concept ${i}`, [{ n: 200 + i, printed: `${i}`, text: "Words." }]);
  const before = await app.statuses();
  // As a version that only kept the log left them, and one that is wrong.
  await app.t.run(async (ctx) => {
    const all = await ctx.db.query("concepts").collect();
    await ctx.db.patch(all[0]!._id, { status: "not_started", estimate: 0.2 });
    await ctx.db.patch(all.at(-1)!._id, { status: "mastered", estimate: 1 });
  });

  await app.t.mutation(internal.learnerModel.rebuild, {});
  await app.t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await app.statuses()).toEqual(before);
});

test("a Thread without a Concept has none above it", async () => {
  const app = await learnerInThread({ withConcept: false });
  expect(await app.concept()).toBeUndefined();
});

test("nobody else sees a Concept's details", async () => {
  const app = await learnerInThread();
  const { _id: concept } = await app.concept();
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.query(api.learnerModel.get, { concept })).rejects.toThrow("This concept doesn't exist.");
});
