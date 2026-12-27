// A part of a photo that couldn't be read, marked [?] in its text, that the tutor has to ask about.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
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
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];
const ASKS_GAP: Step[] = [judged("unreadable"), "What is at the [?]?"];
const WITH_GAP = "Yes, its index is [?].";

const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const results = async (app: App) =>
  (await app.read()).flatMap(({ result }) => (result ? [[result.outcome, result.hadPhoto === true]] : []));
const answers = async (app: App) => (await app.log()).map(({ answer }) => answer);

test("the question stays open, and nothing is logged or counted as a failed reply", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);

  expect(await results(app)).toEqual([]);
  expect(await app.details()).toMatchObject({ estimate: 0.2, counted: 0, parts: [{ state: "untouched", results: [] }, {}] });
  expect(await app.isAsking()).toBe(true);

  await app.says("Hm.", reply("other"));
  expect(lastSent(app)).toContain("Open question, on part 1: Is N normal in G?");
  expect(lastSent(app)).toContain("Failed replies to it so far: 0");
});

test.each<[Kind, string]>([["right", "pass"], ["wrong", "miss"]])("what they say it is makes the answer whole, which can be %s", async (kind, outcome) => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);

  await app.says("It says 2.", reply(kind));

  expect(lastSent(app)).toContain(`<thread_state>`);
  expect(lastSent(app).split("</thread_state>")[0]).toContain(WITH_GAP);
  expect(await results(app)).toEqual([[outcome, true]]);
  expect(await answers(app)).toEqual([`${WITH_GAP}\n\nIt says 2.`]);
});

test("a question that comes between, and a second gap, lose nothing of the answer", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);
  await app.says("What is an index?", reply("asks_fact"));
  await app.saysWithPhoto("It is [?], the cosets.", ASKS_GAP);
  await app.says("2", reply("right"));
  expect(await answers(app)).toEqual([`${WITH_GAP}\n\nIt is [?], the cosets.\n\n2`]);
  expect(await results(app)).toEqual([["pass", true]]);
});

test("an answer that was made whole is dropped once it has been judged", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);
  await app.says("It says 2.", reply("partial"));
  await app.says("Two cosets, so both agree.", reply("other"));
  expect(lastSent(app).split("<learner>")[0]).not.toContain(WITH_GAP);
});

test("the reason for a right answer can have a gap too, and so can the answer before it", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right_no_reason"));
  await app.saysWithPhoto("Its index is [?].", ASKS_GAP);
  await app.says("2", reply("right", asks(2, "Is a kernel normal?")));
  await app.saysWithPhoto("[?], always.", ASKS_GAP);
  await app.says("Yes", reply("right_no_reason"));
  await app.says("Conjugates go to e.", reply("right"));
  expect(await answers(app)).toEqual(["Yes.\n\nIts index is [?].\n\n2", "[?], always.\n\nYes\n\nConjugates go to e."]);
  expect(await results(app)).toEqual([["pass", true], ["pass", true]]);
});

test("a typed answer isn't said to be from a photo because of another message", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("Hello.", reply("other"));
  await app.says(WITH_GAP, ASKS_GAP);
  await app.says("It says 2.", reply("right"));
  expect(await results(app)).toEqual([["pass", false]]);
});

test("asking what it says isn't a question of its own, also if the reply puts it down as one", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, [...ASKS_GAP, asks(1, "What does the [?] say?", "2")]);
  await app.says("Hm.", reply("other"));
  expect(lastSent(app)).toContain("Open question, on part 1: Is N normal in G?");
  expect(lastSent(app)).not.toContain("What does the [?] say?");
});

test("the Learner can also edit the message in place of replying, and the answer still counts", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);
  app.willAnswer(reply("right"));
  const { _id: message } = (await app.read()).at(-2)!;
  await app.learner.mutation(api.messages.edit, { message, text: "Yes, its index is 2." });
  await app.replyEnds();
  expect(await results(app)).toEqual([["pass", true]]);
  expect(await answers(app)).toEqual(["Yes, its index is 2."]);
});

test("what they say it is can be judged apart, with the answer that it belongs to", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);
  await app.says("It says 2.", ["Right."], [judged("right")]);
  expect(app.requests.at(-1)!.job).toBe("judging");
  expect(lastSent(app)).toContain(WITH_GAP);
  expect(await answers(app)).toEqual([`${WITH_GAP}\n\nIt says 2.`]);
});

test("a gap is asked about with no question open too, and nothing is left behind", async () => {
  const app = await learnerInThread({ lead: "tutor" });
  await app.saysWithPhoto("Is [?] normal?", ASKS_GAP);
  expect(await app.isAsking()).toBe(false);
  expect(await results(app)).toEqual([]);
  await app.says("A kernel.", reply("other", asks(2, "Is a kernel normal?")));
  await app.says("Always.", reply("right"));
  expect(await answers(app)).toEqual(["Always."]);
});

test.each<[Kind, Step[]]>([["right_no_reason", reply("right_no_reason")], ["unreadable", ASKS_GAP]])(
  "an answer judged %s is still from its photo after an aside that has its last words",
  async (_kind, first) => {
    const app = await learnerWithQuestion();
    await app.saysWithPhoto("Its index is [?].\n\nYes.", first);
    await app.says("Yes.", reply("other"));
    await app.says("Two cosets.", reply("right"));
    expect(await results(app)).toEqual([["pass", true]]);
  },
);

test("a dispute about an answer whose gap was filled has the question and the whole answer", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto(WITH_GAP, ASKS_GAP);
  await app.says("It says 2.", reply("partial"));
  app.willAnswer(reply("pushback"));
  const { _id } = (await app.read()).at(-1)!;
  await app.learner.mutation(api.flags.flag, { reply: _id, reason: "judged_wrongly" });
  await app.replyEnds();
  const [, disputed] = /<disputed>(.*)<\/disputed>/s.exec(lastSent(app))!;
  expect(disputed).toContain("The question then: Is N normal in G?");
  expect(disputed).toContain(`Their message then: ${WITH_GAP}\n\nIt says 2.`);
});

test("without a Concept the tutor is told to ask about a gap too", async () => {
  const app = await learnerInThread({ withConcept: false });
  await app.saysWithPhoto("Is [?] a group?", ASKS_GAP);
  expect(app.requests.at(-1)!.system).toMatch(/kind is unreadable, and you ask/);
});
