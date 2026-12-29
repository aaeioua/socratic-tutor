import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

type App = Awaited<ReturnType<typeof learnerInThread>>;

/** The Learner presses one of the two buttons in the details of the Concept being taught. */
async function corrects(app: App, says: "i_know_this" | "i_dont_know_this") {
  await app.learner.mutation(api.learnerModel.correct, { concept: (await app.concept())._id, says });
  await seconds(1);
}
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;

test("I know this masters the Concept at once, as the Learner's own word", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong"));
  expect((await app.details()).ownWord).toBe(false);

  const said = Date.now();
  await corrects(app, "i_know_this");

  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);
  const { status, estimate, counted, ownWord, corrections, parts } = await app.details();
  expect({ status, estimate, counted, ownWord }).toEqual({ status: "mastered", estimate: 0.95, counted: 0, ownWord: true });
  expect(corrections).toMatchObject([{ at: said, says: "i_know_this" }]);
  expect(parts).toMatchObject([
    { state: "passed", onWord: true, results: [{ answer: "No.", outcome: "miss" }] },
    { state: "passed", onWord: true, results: [] },
  ]);
});

test("the log keeps each correction with its time and the Parts there were", async () => {
  const app = await learnerInThread();
  const began = Date.now();
  await corrects(app, "i_know_this");
  await corrects(app, "i_dont_know_this");

  const parts = ["part-a", "part-b"];
  const log = await app.t.run(async (ctx) => await ctx.db.query("log").collect());
  expect(log).toMatchObject([
    { at: began, entry: { type: "correction", says: "i_know_this", parts } },
    { at: began + 1000, entry: { type: "correction", says: "i_dont_know_this", parts } },
  ]);
});

test("a miss after I know this reopens the Concept, and the other Part stays on the Learner's word", async () => {
  const app = await learnerInThread();
  await corrects(app, "i_know_this");
  await app.says("Test me anyway", reply("other", ON_FIRST));
  await app.says("No.", reply("wrong"));

  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
  expect(await app.details()).toMatchObject({
    ownWord: false,
    counted: 1,
    parts: [{ state: "shaky", onWord: false }, { state: "passed", onWord: true }],
  });
});

test("I don't know this starts the Concept again, with the earlier answers still in its details", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right"));

  await corrects(app, "i_dont_know_this");

  expect(await app.statuses()).toEqual([["Normal subgroup", "not_started"]]);
  expect(await app.details()).toMatchObject({
    status: "not_started",
    estimate: 0.2,
    counted: 0,
    parts: [{ state: "untouched", results: [{ answer: "Yes.", outcome: "pass" }] }, { state: "untouched" }],
  });
});

test("a tutor who leads goes on to the next Concept from the first message after I know this", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);

  await corrects(app, "i_know_this");
  await app.says("Go on", reply("other", asks(1, "What is a kernel?", "What goes to e.")));

  expect((await app.concept()).name).toBe("Kernels");
  expect(await app.isAsking()).toBe(true);
  // The question that was open before gave nothing.
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"], ["Kernels", "not_started"]]);
  expect((await app.details()).counted).toBe(0);
});

test("a tutor who leads comes back to a question on the other Part once a miss has reopened the Concept", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await corrects(app, "i_know_this");
  await app.says("No.", reply("wrong"));
  await app.says("I give up", reply("wants_answer"));
  await app.says("Next", reply("other", asks(2, "Is a kernel normal?", "Always.")));
  await app.says("Hm", reply("other"));
  await app.says("Never.", reply("wrong"));
  expect((await app.details()).parts).toMatchObject([{ state: "shaky" }, { state: "shaky", onWord: false }]);
});

test("a wrong answer after I know this counts, also to a question that was open or missed before", async () => {
  const app = await learnerWithQuestion();
  await corrects(app, "i_know_this");
  await app.says("No.", reply("wrong"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);

  await corrects(app, "i_know_this");
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);
  await app.says("Still no.", reply("wrong"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
});

test("a right answer after I don't know this counts, unless there was help with the question", async () => {
  const app = await learnerWithQuestion();
  await corrects(app, "i_dont_know_this");
  await app.says("Yes.", reply("right", ON_FIRST));
  expect(await app.details()).toMatchObject({ status: "learning", counted: 1 });

  await app.says("No.", reply("wrong"));
  await corrects(app, "i_dont_know_this");
  await app.says("Yes.", reply("right"));
  expect(await app.details()).toMatchObject({ status: "learning", counted: 0, parts: [{ state: "shaky" }, {}] });
});

test("after I don't know this, the tutor is told that nothing was asked or explained", async () => {
  const app = await learnerWithQuestion();
  await app.says("No idea.", reply("dont_know"));
  await corrects(app, "i_dont_know_this");
  await app.says("Go on", reply("other"));

  expect(lastSent(app)).toMatch(/1\. .*\(not asked about yet\)\n2\. .*\(not asked about yet\)/);
});

test("a correction made while a reply is written stands over the answer that it is to", async () => {
  const app = await learnerWithQuestion();
  app.willAnswer([judged("wrong"), "Not ", 3000, "so.", ON_FIRST]);
  await app.send("No.");
  await seconds(1);
  await corrects(app, "i_know_this");
  await app.replyEnds();

  expect((await app.details()).parts[0]).toMatchObject({ onWord: true, results: [{ answer: "No.", outcome: "miss" }] });
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);
  // The next answer comes after it.
  await app.says("No again.", reply("wrong"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
});

test("a correction of another Concept leaves the open question alone", async () => {
  const app = await learnerWithQuestion();
  const concept = await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);
  await app.learner.mutation(api.learnerModel.correct, { concept, says: "i_know_this" });
  expect(await app.statuses()).toEqual([["Normal subgroup", "not_started"], ["Kernels", "mastered"]]);
  expect(await app.isAsking()).toBe(true);
});

test("a Concept without Parts can't be corrected yet, nor can somebody else's", async () => {
  const app = await learnerInThread();
  const { _id: concept } = await app.concept();
  const says = "i_know_this";
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.mutation(api.learnerModel.correct, { concept, says })).rejects.toThrow("This concept doesn't exist.");
  await app.t.run(async (ctx) => await ctx.db.patch(concept, { parts: [] }));
  await expect(app.learner.mutation(api.learnerModel.correct, { concept, says })).rejects.toThrow("can't be corrected yet");
});
