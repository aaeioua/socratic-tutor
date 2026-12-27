// "Photo was misread" on the line about a result.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerWithQuestion } from "../tests/learnerInThread";
import type { learnerInThread } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];
const SMALLER = asks(1, "How many cosets has N?", "Two.");
const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const ON_SECOND = asks(2, "Is a kernel normal?", "Always.");

/** The replies with a line about a result, oldest first. */
const judgedReplies = async (app: App) => (await app.read()).filter(({ result }) => result);
/** What each of those lines says, and whether "Photo was misread" is on it. */
const lines = async (app: App) =>
  (await judgedReplies(app)).map(({ result }) => [result!.withdrawn ? "withdrawn" : result!.outcome, result!.hadPhoto === true]);
/** Presses "Photo was misread" on one of those lines, counted from the oldest. */
async function misread(app: App, line = 0) {
  const { _id } = (await judgedReplies(app))[line]!;
  await app.learner.mutation(api.messages.photoWasMisread, { reply: _id });
}
/** The results of the Concept being taught that still stand. */
const standing = async (app: App) =>
  (await app.details()).parts.flatMap(({ results }) =>
    results.flatMap(({ answer, outcome, withdrawn }) => (withdrawn ? [] : [[answer, outcome]])),
  );

test.each<[Kind, string]>([["right", "pass"], ["wrong", "miss"]])("a photo judged %s is withdrawn at once, without the tutor", async (kind, outcome) => {
  const app = await learnerWithQuestion();
  const before = await app.details();
  await app.saysWithPhoto("Yes.", reply(kind));
  expect(await lines(app)).toEqual([[outcome, true]]);
  const asked = app.requests.length;

  await misread(app);

  expect(app.requests).toHaveLength(asked);
  expect(await lines(app)).toEqual([["withdrawn", true]]);
  expect(await app.details()).toMatchObject({
    status: before.status,
    estimate: before.estimate,
    counted: 0,
    parts: [{ state: "untouched", results: [{ answer: "Yes.", outcome, withdrawn: true, withdrawnBy: "misread" }] }, {}],
  });
  expect((await app.read()).slice(-2).map(({ shown }) => shown)).toEqual(["Yes.", "The reply."]);
});

test("only an answer that had a photo has this, also if only its reason was asked for and typed", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("Yes.", reply("right_no_reason"));
  expect(await lines(app)).toEqual([]);
  await app.says("By its cosets.", reply("right", ON_SECOND));
  await app.says("Never.", reply("wrong", SMALLER));
  expect(await lines(app)).toEqual([["pass", true], ["miss", false]]);

  await expect(misread(app, 1)).rejects.toMatchObject({ data: { code: "NO_PHOTO_RESULT" } });
  await misread(app, 0);
  expect(await lines(app)).toEqual([["withdrawn", true], ["miss", false]]);
});

test("it can't be said twice, of what the tutor withdrew, of a message, or by someone else", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("No.", reply("wrong", SMALLER));
  const { _id: judgedReply } = (await judgedReplies(app))[0]!;
  const others = app.t.withIdentity({ subject: "other" }).mutation(api.messages.photoWasMisread, { reply: judgedReply });
  await expect(others).rejects.toMatchObject({ data: { code: "NO_MESSAGE" } });
  const { _id: own } = (await app.read()).at(-2)!;
  await expect(app.learner.mutation(api.messages.photoWasMisread, { reply: own })).rejects.toMatchObject({ data: { code: "NO_PHOTO_RESULT" } });

  await misread(app);
  await expect(misread(app)).rejects.toMatchObject({ data: { code: "WITHDRAWN" } });

  await app.says("Go on", reply("other", ON_SECOND));
  await app.saysWithPhoto("Never.", reply("wrong", SMALLER));
  await app.says("I was right!", [judged("pushback", { misjudged: true }), "You were."]);
  await expect(misread(app, 1)).rejects.toMatchObject({ data: { code: "WITHDRAWN" } });
  expect((await app.details()).parts[1]!.results).toMatchObject([{ withdrawn: true }]);
  expect((await app.details()).parts[1]!.results[0]!.withdrawnBy).toBeUndefined();
});

test.each<Kind>(["right", "wrong"])("while the question is open, no later answer to it counts, such as one that is %s", async (kind) => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("No.", reply("wrong", SMALLER));
  await misread(app);
  await app.says("What is a coset?", reply("asks_fact"));
  await app.says("Two.", reply(kind));
  expect(await standing(app)).toEqual([["Two.", "not_counted"]]);
  expect(await app.details()).toMatchObject({ estimate: 0.2, counted: 0 });
});

test("an answer that is being judged meanwhile doesn't count either", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("No.", reply("wrong", SMALLER));
  app.willAnswer([judged("wrong"), "Not ", 3000, "so."]);
  await app.send("Three.");
  await misread(app);
  await app.replyEnds();
  expect(await standing(app)).toEqual([["Three.", "not_counted"]]);
});

test("nor does one that takes the place of the last message", async () => {
  const app = await learnerWithQuestion();
  const edits = async (text: string, answer: Step[]) => {
    app.willAnswer(answer);
    const { _id: message } = (await app.read()).findLast(({ role }) => role === "learner")!;
    await app.learner.mutation(api.messages.edit, { message, text });
    await app.replyEnds();
  };
  await app.saysWithPhoto("No.", reply("wrong", SMALLER));
  await app.says("What is a coset?", reply("asks_fact"));
  await misread(app);
  await edits("Two.", reply("right", ON_SECOND));
  expect(await standing(app)).toEqual([["Two.", "not_counted"]]);

  // The misread answer itself is withdrawn once.
  await app.saysWithPhoto("Never.", reply("wrong", SMALLER));
  await misread(app, 2);
  await edits("Always.", reply("right"));
  expect(await standing(app)).toEqual([["Two.", "not_counted"], ["Always.", "not_counted"]]);
  const log = await app.t.run((ctx) => ctx.db.query("log").collect());
  const withdrawn = log.flatMap(({ entry }) => (entry.type === "withdrawal" ? [entry.result] : []));
  expect(new Set(withdrawn).size).toBe(withdrawn.length);
  expect((await app.details()).parts[1]!.results[0]).toMatchObject({ withdrawnBy: "misread" });
});

test("the Part of an older answer is asked again with a fresh question, which counts", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.saysWithPhoto("Yes.", reply("right", ON_SECOND));
  await misread(app);
  expect((await app.concept()).parts).toMatchObject([{ state: "untouched" }, { state: "untouched" }]);

  await app.says("Always.", reply("right", ON_FIRST));
  // What the tutor is told to do after a right answer.
  expect(/^right: .*$/m.exec(app.requests.at(-1)!.messages.at(-1)!.text)![0]).toMatch(/part 1/);
  await app.says("Yes, its index is 2.", reply("right"));

  expect(await standing(app)).toEqual([["Yes, its index is 2.", "pass"], ["Always.", "pass"]]);
});

test("a Concept that the answer mastered isn't any more, also once the Thread is on the next one", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);
  const { _id: concept } = await app.concept();
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.saysWithPhoto("Yes, its index is 2.", reply("right", asks(1, "What is a kernel?", "What goes to e.")));
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"], ["Kernels", "not_started"]]);

  await misread(app, 2);

  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"], ["Kernels", "not_started"]]);
  const [first] = await app.learner.query(api.concepts.list, { project: app.project });
  expect(first!.reviewDates ?? []).toEqual([]);
  expect((await app.learner.query(api.learnerModel.get, { concept })).counted).toBe(2);
  // The question on the next Concept is another one, so its answer counts.
  expect((await app.concept()).name).toBe("Kernels");
  await app.says("What goes to e.", reply("right"));
  expect(await standing(app)).toEqual([["What goes to e.", "pass"]]);
});

test.each([undefined, "Yes."])("if the tutor then admits a mistake too, quoting %s, no other result is withdrawn for it", async (quoted) => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.saysWithPhoto("Yes.", reply("wrong", SMALLER));
  await misread(app, 1);
  await app.says("The photo was misread!", [judged("pushback", { misjudged: true, misjudgedAnswer: quoted }), "I see."]);
  expect(await lines(app)).toEqual([["pass", false], ["withdrawn", true]]);
});

test("How it's going leaves the result out, and doesn't count it as withdrawn", async () => {
  const app = await learnerWithQuestion();
  const measures = () => app.learner.action(api.measures.get);
  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Again", reply("other", ON_FIRST));
  await app.saysWithPhoto("Yes.", reply("right"));
  expect(await measures()).toMatchObject({ passedAfterExplanation: { count: 1, of: 1 }, withdrawn: { count: 0, of: 2 } });

  await misread(app, 1);

  expect(await measures()).toMatchObject({
    passedAfterExplanation: { count: 0, of: 0 },
    // The question did end.
    justTellMe: { count: 1, of: 2 },
    withdrawn: { count: 0, of: 1 },
  });
});
