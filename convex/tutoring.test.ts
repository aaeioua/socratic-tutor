import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asks, FAKE_MODEL, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, OPENING, PAGES, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { ModelRequest } from "./model";
import type { Kind, Lead } from "./policy";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});


const SMALLER = asks(1, "How many cosets has N?", "Two.");
const ANOTHER = asks(2, "Is a kernel normal?", "Always.");

describe.each<Lead>(["learner", "tutor"])("what a message does, with the %s leading", (lead) => {
  test.each<[Kind, { asked?: string; stillAsking: boolean; logged: string[] }]>([
    ["right", { asked: lead === "tutor" ? ANOTHER : undefined, stillAsking: lead === "tutor", logged: ["pass"] }],
    ["right_no_reason", { stillAsking: true, logged: [] }],
    ["right_bad_reason", { asked: SMALLER, stillAsking: true, logged: ["miss"] }],
    ["partial", { asked: SMALLER, stillAsking: true, logged: [] }],
    ["wrong", { asked: SMALLER, stillAsking: true, logged: ["miss"] }],
    ["dont_know", { asked: SMALLER, stillAsking: true, logged: ["miss"] }],
    ["asks_fact", { stillAsking: true, logged: [] }],
    ["asks_why", { stillAsking: true, logged: [] }],
    ["wants_answer", { stillAsking: false, logged: ["not_counted"] }],
    ["pushback", { stillAsking: true, logged: [] }],
    ["other", { stillAsking: true, logged: [] }],
  ])("%s", async (kind, { asked = "", stillAsking, logged }) => {
    const app = await learnerWithQuestion({ lead });

    await app.says("My message.", [judged(kind), "The reply.", asked]);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "The reply.", status: "complete" });
    expect(await app.isAsking()).toBe(stillAsking);
    expect(await app.outcomes()).toEqual(logged.map((outcome) => [kind, outcome]));
  });
});

describe("the one result of a question", () => {
  const cases: [name: string, turns: Step[][], outcomes: [Kind, string][]][] = [
    ["right once the reason was asked for", [[judged("right_no_reason"), "Why?"], [judged("right"), "Yes."]], [["right", "pass"]]],
    ["right, and never a reason", [[judged("right_no_reason"), "Why?"], [judged("dont_know"), "Because."]], [["right_no_reason", "not_counted"]]],
    ["right only after a hint", [[judged("partial"), "And?", SMALLER], [judged("right"), "Yes.", ANOTHER]], [["right", "not_counted"]]],
    ["wrong, then right", [[judged("wrong"), "No.", SMALLER], [judged("right"), "Yes.", ANOTHER]], [["wrong", "miss"]]],
    ["wrong three times", [[judged("wrong"), "No.", SMALLER], [judged("wrong"), "No.", SMALLER], [judged("wrong"), "It is so.", ANOTHER]], [["wrong", "miss"]]],
    ["right after an answer to why", [[judged("asks_why"), "Because. So?"], [judged("right"), "Yes."]], [["right", "not_counted"]]],
    [
      "right after an explanation of something new",
      [[judged("dont_know"), "It means this. Now, is N normal?"], [judged("right"), "Yes."]],
      [["dont_know", "miss"], ["right", "not_counted"]],
    ],
    [
      "wrong after an explanation of something new",
      [[judged("dont_know"), "It means this. Now, is N normal?"], [judged("wrong"), "No.", SMALLER]],
      [["dont_know", "miss"], ["wrong", "miss"]],
    ],
    ["right after a fact and a dispute", [[judged("asks_fact"), "A set."], [judged("pushback"), "It holds."], [judged("right"), "Yes."]], [["right", "pass"]]],
  ];

  test.each(cases)("%s", async (_name, turns, outcomes) => {
    const app = await learnerWithQuestion();
    for (const turn of turns) await app.says("My message.", turn);
    expect(await app.outcomes()).toEqual(outcomes);
  });
});

test("a result can be read without its Thread", async () => {
  const app = await learnerWithQuestion();
  await app.says("Er, half.", [judged("partial"), "Nearly. How many cosets?", SMALLER]);

  await app.says("Three.", [judged("wrong"), "No.", { model: "claude-exact-1" }]);

  expect(await app.log()).toEqual([
    {
      type: "result",
      part: "part-a",
      root: "Is N normal in G?",
      question: "How many cosets has N?",
      answer: "Three.",
      kind: "wrong",
      outcome: "miss",
      justTaught: false,
      helped: true,
      model: "claude-exact-1",
      effort: "low",
      message: (await app.read()).at(-1)!._id,
      // The reply that first asked it.
      questionId: (await app.read())[1]!._id,
      answerFrom: [(await app.read()).at(-2)!._id],
    },
  ]);
});

test("a pass moves a tutor who leads on to the next Part", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  // Without its number, the question belongs to the Part that the tutor was to go on to.
  await app.says("Yes.", [judged("right"), "Right. Kernels?", ANOTHER.replace(' part="2"', "")]);

  await app.says("Always, by conjugation.", [judged("right"), "Right. That was all."]);

  expect((await app.log()).map(({ part, outcome }) => [part, outcome])).toEqual([
    ["part-a", "pass"],
    ["part-b", "pass"],
  ]);
});

test("a pass in another Thread meanwhile doesn't change what this one's reply did", async () => {
  const app = await learnerWithQuestion();
  // New to them, so it is explained and asked again.
  app.willAnswer([judged("dont_know"), 2000, "It means this. Now, is N normal?"]);
  await app.send("Never met it.");
  await seconds(1);
  await app.t.run(async (ctx) => {
    const { owner, project, concept } = (await ctx.db.get(app.thread))!;
    const answered = { question: "Why?", answer: "Because.", kind: "right", outcome: "pass", model: FAKE_MODEL } as const;
    const entry = { type: "result" as const, part: "part-b", questionId: "q", answerFrom: [], ...answered };
    await ctx.db.insert("log", { owner, project, concept: concept!, at: Date.now(), entry });
  });
  await app.replyEnds();

  await app.says("Yes, its cosets agree.", [judged("right"), "Right."]);

  expect((await app.outcomes()).slice(-1)).toEqual([["right", "not_counted"]]);
  // Not a hint, after which the question would have been asked afresh.
  const { explained } = (await app.t.run((ctx) => ctx.db.get(app.thread)))!;
  expect(explained).toEqual(["part-a"]);
});

test("a pass on the Part whose answer was just told isn't counted, even if asked for later", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", [judged("wants_answer"), "Yes."]);
  await app.says("Ask me another", [judged("other"), "Has every subgroup equal cosets?", SMALLER]);

  await app.says("No.", [judged("right"), "Right."]);

  expect(await app.outcomes()).toEqual([
    ["wants_answer", "not_counted"],
    ["right", "not_counted"],
  ]);
});

describe("Just tell me", () => {
  test.each(["Just tell me", "just tell me."])("%j closes the question, however it is judged", async (text) => {
    const app = await learnerWithQuestion();

    await app.says(text, [judged("other"), "Yes, since its cosets agree."]);

    expect(await app.isAsking()).toBe(false);
    expect(await app.outcomes()).toEqual([["wants_answer", "not_counted"]]);
  });

  test("needs no second request when the judge line is missing", async () => {
    const app = await learnerWithQuestion();
    await app.says("Just tell me", ["Yes, since its cosets agree."]);
    expect(await app.outcomes()).toEqual([["wants_answer", "not_counted"]]);
  });
});

describe("what the page shows", () => {
  test("never has a hidden line, or a piece of one, while the reply is written", async () => {
    const app = await learnerInThread();
    const whole = `${judged("other")}Is $a < b$ here?${asks(1, "Is a < b?")}`;
    // In pieces of three letters, each long enough to be saved.
    app.willAnswer(whole.match(/[^]{1,3}/g)!.flatMap((piece) => [piece, 60]));
    await app.send("Hi");

    const seen = await app.shownWithin(10);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "Is $a < b$ here?", status: "complete" });
    expect(seen.length).toBeGreaterThan(4);
    for (const shown of seen) expect("Is $a < b$ here?".startsWith(shown.trimEnd())).toBe(true);
  });

  test("is the same for the opening message and for Just tell me", async () => {
    const app = await learnerWithQuestion();
    await app.says("Just tell me", [judged("wants_answer"), "Yes."]);
    expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hi", "Let's begin. Is N normal?", "Just tell me", "Yes."]);
  });
});

describe("what the model gets", () => {
  const sent = ({ messages }: ModelRequest) => messages.map(({ text }) => text).join("\n");
  const count = (request: ModelRequest, words: string) => sent(request).split(words).length - 1;

  test("one request for a message, always with the same system prompt", async () => {
    const app = await learnerWithQuestion();
    await app.setLead("tutor");
    await app.says("Yes.", [judged("right"), "Right.", ANOTHER]);
    await app.says("Just tell me", [judged("wants_answer"), "Always."]);

    expect(app.requests.map(({ job }) => job)).toEqual(["tutoring", "tutoring", "tutoring"]);
    expect(new Set(app.requests.map(({ system }) => system)).size).toBe(1);
  });

  test("the Concept's pages once, and only ever added to", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", [judged("right"), "Right."]);

    const [first, second] = app.requests;
    expect(count(first!, PAGES[0]!.text)).toBe(1);
    expect(count(second!, PAGES[0]!.text)).toBe(1);
    expect(second!.messages[0]).toEqual(first!.messages[0]);
  });

  test("the pages again if the message they went with never got an answer", async () => {
    const app = await learnerInThread();
    await app.says("Hi", [{ message: "Busy." }]);
    await app.says("Hello?", OPENING);
    expect(count(app.requests[1]!, PAGES[0]!.text)).toBe(1);

    // By now they are in the Thread, so the first message goes without them.
    const [waiting] = await app.read();
    app.willAnswer([judged("other"), "Hi."]);
    await app.learner.mutation(api.messages.sendAgain, { message: waiting!._id, text: "Hi" });
    await app.replyEnds();
    expect(count(app.requests[2]!, PAGES[0]!.text)).toBe(1);
  });

  test("a page that can't pass for the app or the Learner", async () => {
    const app = await learnerWithQuestion();
    expect(count(app.requests[0]!, "</concept_pages>")).toBe(1);
    expect(count(app.requests[0]!, "<learner>")).toBe(1);
    expect(sent(app.requests[0]!)).toContain("Kernels are normal.");
  });

  test("its own hidden lines, on every reply it gave", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", ["Right."], [judged("right")]);
    await app.says("Thanks.", [judged("other"), "Go on."]);

    const replies = app.requests.at(-1)!.messages.filter(({ role }) => role === "tutor");
    expect(replies.map(({ text }) => text)).toEqual([
      OPENING.join(""),
      expect.stringMatching(/^<judge>.*"kind": "right"}<\/judge>\nRight\.$/),
    ]);
  });
});

describe("a reply without a judge line", () => {
  test("has the message judged by a second request", async () => {
    const app = await learnerWithQuestion();

    await app.says("No.", ["Not so.", SMALLER], [judged("wrong"), { model: "judge-1" }]);

    expect(app.requests.map(({ job }) => job)).toEqual(["tutoring", "tutoring", "judging"]);
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Not so.", model: FAKE_MODEL });
    expect(await app.log()).toMatchObject([{ kind: "wrong", outcome: "miss", model: "judge-1" }]);
  });

  test("stands when nobody can judge the message, which then counts for nothing", async () => {
    const app = await learnerWithQuestion();

    await app.says("Yes.", ["Right."], [{ message: "Busy." }]);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "Right.", status: "complete" });
    expect(await app.log()).toEqual([]);
    expect(await app.isAsking()).toBe(true);
  });
});

test("the tutor's word that it misjudged an earlier answer is kept", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", [judged("wrong"), "Not so.", SMALLER]);
  await app.says("But look.", [judged("pushback", { misjudged: true }), "You were right."]);

  const kept = await app.t.run((ctx) => ctx.db.query("messages").collect());
  expect(kept.flatMap(({ judged }) => (judged ? [[judged.kind, judged.misjudged]] : []))).toEqual([
    ["other", false],
    ["wrong", false],
    ["pushback", true],
  ]);
});

describe("a reply that ends early", () => {
  const slowly = (kind: Kind, asked: string): Step[] => [judged(kind), "Right. ", 5000, "Next?", asked];

  test("keeps its judgement when it is stopped, and opens no new question", async () => {
    const app = await learnerWithQuestion({ lead: "tutor" });
    app.willAnswer(slowly("right", ANOTHER));
    await app.send("Yes.");
    await seconds(1);

    await app.stop();
    await seconds(30);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "Right. ", status: "stopped" });
    expect(await app.log()).toMatchObject([{ kind: "right", outcome: "pass", model: FAKE_MODEL }]);
    expect(await app.isAsking()).toBe(false);
  });

  test("keeps its judgement when it is stopped before its first word", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("wrong"), 5000, "No."]);
    await app.send("No.");
    await seconds(1);

    await app.stop();

    expect((await app.read()).at(-1)).toMatchObject({ shown: "", status: "stopped" });
    expect(await app.outcomes()).toEqual([["wrong", "miss"]]);
    expect(await app.isAsking()).toBe(true);
  });

  test("counts for nothing when it is stopped before the judgement", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("wrong").slice(0, 30), 5000, "No."]);
    await app.send("No.");
    await seconds(1);

    await app.stop();

    expect((await app.read()).at(-1)).toMatchObject({ role: "learner", status: "waiting" });
    expect(await app.log()).toEqual([]);
  });

  test("counts for nothing when it is cut off, but the one that replaces it does", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("wrong"), "Not ", { breakOff: true }], [judged("right"), "Right."]);
    await app.send("Yes.");
    await seconds(1);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "Not ", status: "cut_off" });
    expect(await app.log()).toEqual([]);

    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Right.", status: "complete" });
    expect(await app.outcomes()).toEqual([["right", "pass"]]);
  });

  test("counts for nothing when it is cut off and then stopped", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("wrong"), "Not ", { breakOff: true }]);
    await app.send("Yes.");
    await seconds(1);

    await app.stop();

    expect(await app.log()).toEqual([]);
    // Not even as help, so the next answer can still pass.
    await app.says("Yes.", [judged("right"), "Right."]);
    expect(await app.outcomes()).toEqual([["right", "pass"]]);
  });

  test("counts for nothing when it meets a problem", async () => {
    const app = await learnerWithQuestion();
    await app.says("No.", [judged("wrong"), "Not ", { message: "The allowance is used up." }]);

    expect((await app.read()).at(-1)).toMatchObject({ shown: "Not ", status: "cut_off" });
    expect(await app.log()).toEqual([]);
  });
});

describe("who leads", () => {
  test("changes from the next message on, and each message says who led", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("right"), 1000, "Right."], [judged("other"), "Then this."]);
    await app.send("Yes.");
    await seconds(0.5);

    // The reply being written still goes by the old one.
    await app.setLead("tutor");
    await app.replyEnds();
    await app.says("Go on.");

    const mine = (await app.read()).filter(({ role }) => role === "learner");
    expect(mine.map(({ lead }) => lead)).toEqual(["learner", "learner", "tutor"]);
    expect(await app.learner.query(api.threads.get, { thread: app.thread })).toMatchObject({ lead: "tutor" });
  });

  test("is only for the owner to see and to change", async () => {
    const { t, thread } = await learnerInThread();
    const other = t.withIdentity({ subject: "other" });
    const refused = { data: { code: "NO_THREAD" } };
    await expect(other.query(api.threads.get, { thread })).rejects.toMatchObject(refused);
    await expect(other.mutation(api.threads.setLead, { thread, lead: "tutor" })).rejects.toMatchObject(refused);
  });
});

test("a Thread without a Concept is answered, but nothing in it is asked or logged", async () => {
  const app = await learnerInThread({ withConcept: false });

  await app.says("Is N normal?", ["What do you think?", SMALLER]);

  expect((await app.read()).at(-1)).toMatchObject({ shown: "What do you think?", status: "complete" });
  expect(app.requests).toHaveLength(1);
  expect(await app.isAsking()).toBe(false);
  expect(await app.log()).toEqual([]);
});
