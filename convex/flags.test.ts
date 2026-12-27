import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import type { learnerInThread } from "../tests/learnerInThread";
import { learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;
type Reason = FunctionArgs<typeof api.flags.flag>["reason"];

const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];
/** The tutor finds that it judged an answer wrongly, and which if it says so. */
const agrees = (misjudgedAnswer?: string): Step[] => [
  judged("pushback", { misjudged: true, misjudgedAnswer }),
  "You were right.",
];
const holds = () => reply("pushback");

/** The tutor's reply to the message with these words. */
async function replyTo(app: App, words: string) {
  const messages = await app.read();
  return messages[messages.findIndex(({ shown }) => shown === words) + 1]!;
}
async function flags(app: App, words: string, reason: Reason) {
  await app.learner.mutation(api.flags.flag, { reply: (await replyTo(app, words))._id, reason });
}
/** Presses "Judged me wrongly" on the reply to a message, and waits for what the tutor says to it. */
async function disputes(app: App, words: string, answer: Step[]) {
  app.willAnswer(answer);
  await flags(app, words, "judged_wrongly");
  await app.replyEnds();
}
const exported = async (app: App, words: string) =>
  await app.learner.query(api.flags.exported, { reply: (await replyTo(app, words))._id });
/** The line under each answer that has one. */
const lines = async (app: App) =>
  (await app.read()).flatMap(({ result }) => (result ? [[result.outcome, result.withdrawn ?? false]] : []));
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;

describe("a flagged reply", () => {
  test("is kept with the reason, the turns before it, what the model was sent and the exact model", async () => {
    const app = await learnerWithQuestion();
    await app.says("Where is it?", [finds({ pages: ["126"] })], reply("asks_fact", "", 'There [p. 126 "a made up quote here"].'));
    const sent = app.requests.at(-1)!;
    await app.says("Thanks", reply("other"));

    await flags(app, "Where is it?", "wrong_or_badly_cited");

    expect(await exported(app, "Where is it?")).toMatchObject({
      reasons: ["wrong_or_badly_cited"],
      model: "fake-1",
      turnsBefore: [
        { role: "learner", shown: "Hi" },
        { role: "tutor", shown: "Let's begin. Is N normal?", judged: { kind: "other" } },
        { role: "learner", shown: "Where is it?" },
      ],
      reply: {
        shown: (await replyTo(app, "Where is it?")).shown,
        sent: expect.stringContaining('"kind":"asks_fact"') as string,
        judged: { kind: "asks_fact" },
        citations: [{ words: "a made up quote here", found: false }],
      },
      request: { system: sent.system, messages: sent.messages },
    });
  });

  test("shows its reasons in the Thread, each once, and asks the model nothing", async () => {
    const app = await learnerWithQuestion();
    const asked = app.requests.length;
    expect((await replyTo(app, "Hi")).flagged).toBeUndefined();

    await flags(app, "Hi", "not_helpful");
    await flags(app, "Hi", "not_helpful");
    await flags(app, "Hi", "wrong_or_badly_cited");
    await seconds(5);

    const both = ["not_helpful", "wrong_or_badly_cited"];
    expect((await replyTo(app, "Hi")).flagged).toEqual(both);
    expect((await exported(app, "Hi")).reasons).toEqual(both);
    expect(app.requests).toHaveLength(asked);
  });

  test("is kept with what the model had then, also once a long Thread has started the model again", async () => {
    const app = await learnerWithQuestion();
    await app.says("First", reply("other"));
    const { messages } = app.requests.at(-1)!;
    let before = 0;
    for (let i = 0; app.requests.at(-1)!.messages.length > before; i++) {
      before = app.requests.at(-1)!.messages.length;
      await app.says(`Message ${i}`, reply("other", "", "So it goes. ".repeat(1500)));
    }

    await flags(app, "First", "not_helpful");

    expect((await exported(app, "First")).request.messages).toEqual(messages);
  });

  test("may be one that was stopped, with its model", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("other"), "So ", 5000, "it goes."]);
    await app.send("Go on");
    await seconds(1);
    await expect(flags(app, "Go on", "not_helpful")).rejects.toThrow("Only a finished reply can be reported.");
    await app.stop();

    await flags(app, "Go on", "not_helpful");
    expect(await exported(app, "Go on")).toMatchObject({ model: "fake-1", reply: { shown: "So " } });
  });

  test("is found by its Thread, and by no other", async () => {
    const app = await learnerWithQuestion();
    await app.says("Where is it?", reply("asks_fact"));
    await flags(app, "Hi", "not_helpful");
    const other = await app.learner.mutation(api.threads.workOn, { concept: (await app.concept())._id });
    const inThread = (thread: typeof other, by = app.learner) => by.action(api.flags.inThread, { thread });

    expect(await inThread(app.thread)).toEqual([(await replyTo(app, "Hi"))._id]);
    expect(await inThread(other)).toEqual([]);
    await expect(inThread(app.thread, app.t.withIdentity({ subject: "other" }))).rejects.toThrow("doesn't exist");
  });

  test("is nobody else's to flag or export, and a message of the Learner's can't be flagged", async () => {
    const app = await learnerWithQuestion();
    const [message, first] = await app.read();
    const other = app.t.withIdentity({ subject: "other" });
    const about = { reply: first!._id };
    await expect(other.mutation(api.flags.flag, { ...about, reason: "not_helpful" })).rejects.toThrow("doesn't exist");
    await expect(app.learner.query(api.flags.exported, about)).rejects.toThrow("hasn't been reported");
    await flags(app, "Hi", "not_helpful");
    await expect(other.query(api.flags.exported, about)).rejects.toThrow("doesn't exist");
    await expect(
      app.learner.mutation(api.flags.flag, { reply: message!._id, reason: "not_helpful" }),
    ).rejects.toThrow("Only a finished reply can be reported.");
  });
});

describe("judged me wrongly", () => {
  test("asks the tutor to check again, and withdraws the result if it agrees", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes, by its cosets.", reply("wrong"));
    expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);

    await disputes(app, "Yes, by its cosets.", agrees());

    const [message, answer] = (await app.read()).slice(-2);
    expect(message).toMatchObject({ role: "learner", shown: expect.stringContaining("“Yes, by its cosets.”") as string });
    expect(answer!.shown).toBe("You were right.");
    expect(await lines(app)).toEqual([["miss", true]]);
    expect(await app.statuses()).toEqual([["Normal subgroup", "not_started"]]);
    expect(await app.details()).toMatchObject({
      estimate: 0.2,
      counted: 0,
      parts: [{ state: "untouched", results: [{ answer: "Yes, by its cosets.", withdrawn: true }] }, {}],
    });
  });

  test("leaves the result if the tutor holds its position", async () => {
    const app = await learnerWithQuestion();
    await app.says("No.", reply("wrong"));

    await disputes(app, "No.", holds());

    expect(await lines(app)).toEqual([["miss", false]]);
    expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
    expect((await app.details()).counted).toBe(1);
  });

  test("withdraws what the flagged reply judged, whatever came later and whatever the tutor quotes", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await app.says("I give up", reply("wants_answer"));
    await app.says("Ask me", reply("other", asks(2, "Are kernels normal?")));
    await app.says("Never.", reply("wrong"));

    await disputes(app, "Yes.", agrees("Never."));

    expect(await lines(app)).toEqual([["miss", true], ["miss", false]]);
    expect((await app.details()).parts).toMatchObject([{ state: "untouched" }, { state: "shaky" }]);
  });

  test("tells the tutor which answer it is about, and counts as pushback whatever it is judged as", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes, always.", reply("wrong"));
    await app.says("Hm", reply("other"));

    await disputes(app, "Yes, always.", reply("wrong"));

    const [, disputed] = /<disputed>([^]*)<\/disputed>/.exec(lastSent(app))!;
    expect(disputed).toContain("Is N normal in G?");
    expect(disputed).toContain("Yes, always.");
    expect(await lines(app)).toEqual([["miss", false]]);
    // Pushback isn't an answer, so the question is still open.
    expect(await app.isAsking()).toBe(true);
  });

  test("withdraws nothing if the reply gave no result", async () => {
    const app = await learnerWithQuestion();
    await app.says("No.", reply("wrong"));
    await app.says("Partly.", reply("partial"));
    await disputes(app, "Partly.", agrees());
    expect(await lines(app)).toEqual([["miss", false]]);
  });

  test("lets an answer to the question count again, if that is still open", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await disputes(app, "Yes.", agrees());
    await app.says("No, never.", reply("wrong"));
    expect(await lines(app)).toEqual([["miss", true], ["miss", false]]);
    expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
  });

  test("leaves a Concept that the Learner chose since to their next message", async () => {
    const app = await learnerWithQuestion();
    const kernels = await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);
    await app.says("Yes.", reply("wrong"));
    await app.learner.mutation(api.threads.workOn, { concept: kernels, thread: app.thread });

    await disputes(app, "Yes.", agrees());

    expect(await lines(app)).toEqual([["miss", true]]);
    expect((await app.concept()).name).toBe("Normal subgroup");
    await app.says("Go on", reply("other"));
    expect((await app.concept()).name).toBe("Kernels");
  });

  test("goes back to the answer when the tutor's second reply is disputed too", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await disputes(app, "Yes.", holds());
    const [again] = (await app.read()).slice(-2);

    await disputes(app, again!.shown, agrees());

    expect((await app.read()).at(-2)!.shown).toContain("“Yes.”");
    expect(await lines(app)).toEqual([["miss", true]]);
  });

  test("does so too when the first dispute was in the Learner's own words", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await app.says("But I am right.", holds());
    await disputes(app, "But I am right.", agrees("Yes."));
    expect(await lines(app)).toEqual([["miss", true]]);
  });

  test("waits until the tutor has finished, and is then still there to press", async () => {
    const app = await learnerWithQuestion();
    app.willAnswer([judged("other"), "So ", 3000, "it goes."]);
    await app.send("Go on");
    await seconds(1);
    await expect(flags(app, "Hi", "judged_wrongly")).rejects.toThrow("Wait until the tutor has finished");
    expect((await replyTo(app, "Hi")).flagged).toBeUndefined();
    await app.replyEnds();
  });

  test("still withdraws the right result if the message had to be sent again", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await disputes(app, "Yes.", [{ message: "Claude is busy." }]);
    const waiting = (await app.read()).at(-1)!;
    expect(waiting.status).toBe("waiting");

    app.willAnswer(agrees("something else"));
    await app.learner.mutation(api.messages.sendAgain, { message: waiting._id, text: waiting.shown });
    await app.replyEnds();

    expect(await lines(app)).toEqual([["miss", true]]);
  });
});

describe("a dispute in the Learner's own words", () => {
  test("withdraws the result of the answer that the tutor quotes, also if others came later", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes, by its $gH$ cosets.", reply("wrong"));
    await app.says("I give up", reply("wants_answer"));
    await app.says("Ask me", reply("other", asks(2, "Are kernels normal?")));
    await app.says("Never.", reply("wrong"));

    await app.says("My first answer was right.", agrees("yes, by its $gH$"));

    expect(await lines(app)).toEqual([["miss", true], ["miss", false]]);
  });

  test("withdraws the last result if the tutor doesn't say which, and none if it quotes no answer", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await app.says("But I am right.", agrees("Something never said"));
    expect(await lines(app)).toEqual([["miss", false]]);
    await app.says("Look again.", agrees());
    expect(await lines(app)).toEqual([["miss", true]]);
    // It is withdrawn once.
    await app.says("And again.", agrees());
    expect((await app.log()).map(({ type }) => type as string)).toEqual(["result", "withdrawal"]);
  });

  test("doesn't guess between two answers in the same words, unless only one of them wasn't passed", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await app.says("I give up", reply("wants_answer"));
    await app.says("Ask me", reply("other", asks(2, "Are kernels normal?")));
    await app.says("Yes.", reply("right", asks(2, "Is every normal subgroup a kernel?")));
    await app.says("My first yes was right.", agrees("Yes."));
    expect(await lines(app)).toEqual([["miss", true], ["pass", false]]);

    await app.says("Yes.", reply("wrong"));
    await app.says("I give up", reply("wants_answer"));
    await app.says("Ask me", reply("other", asks(2, "Is the whole group normal?")));
    await app.says("Yes.", reply("wrong"));
    await app.says("Yes was right.", agrees("Yes."));
    expect((await lines(app)).slice(2)).toEqual([["miss", false], ["miss", false]]);
  });

  test("isn't undone when a long Thread starts the model again", async () => {
    const app = await learnerWithQuestion();
    const untilRestart = async () => {
      for (let before = 0; app.requests.at(-1)!.messages.length > before; ) {
        before = app.requests.at(-1)!.messages.length;
        await app.says("Go on", reply("other", "", "So it goes. ".repeat(1500)));
      }
    };
    await app.says("Yes.", reply("wrong"));
    await untilRestart();
    expect(app.requests.at(-1)!.messages[0]!.text).toContain("Is N normal in G? (answered wrongly");
    await app.says("My yes was right.", agrees("Yes."));
    await untilRestart();
    expect(app.requests.at(-1)!.messages[0]!.text).toContain("Is N normal in G? (nothing came of it");
  });

  test("doesn't withdraw a result of another Thread", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    const { _id: concept } = await app.concept();
    const thread = await app.learner.mutation(api.threads.workOn, { concept });
    app.willAnswer(agrees());
    await app.learner.mutation(api.messages.send, { thread, text: "You were wrong." });
    await seconds(3);
    expect(await lines(app)).toEqual([["miss", false]]);
  });

  test("no longer tells the tutor that the question was missed", async () => {
    const app = await learnerWithQuestion();
    await app.says("Yes.", reply("wrong"));
    await app.says("I am right.", agrees());
    const { _id: concept } = await app.concept();
    const thread = await app.learner.mutation(api.threads.workOn, { concept });
    app.willAnswer(reply("other"));
    await app.learner.mutation(api.messages.send, { thread, text: "Hi" });
    await seconds(3);
    expect(lastSent(app)).toContain("Is N normal in G?");
    expect(lastSent(app)).not.toContain("answered wrongly");
  });
});

test("an exported reply says how many photos went with a message, and has none of them", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("Yes, as drawn.", [judged("right"), "Right."]);
  await app.learner.mutation(api.flags.flag, { reply: (await replyTo(app, "Yes, as drawn."))._id, reason: "not_helpful" });

  const { request } = await exported(app, "Yes, as drawn.");

  const sent = app.requests.at(-1)!.messages;
  expect(request.messages).toEqual(sent.map(({ role, text, images }) => ({ role, text, ...(images && { photos: 1 }) })));
  expect(request.messages.at(-1)).toMatchObject({ photos: 1 });
});
