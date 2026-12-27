import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];

/** The Learner's last message, as the page has it. */
const lastOwn = async (app: App) => (await app.read()).findLast(({ role }) => role === "learner")!;

/** Edits the Learner's last message, and waits for the new reply. */
async function edits(app: App, text: string, ...answers: Step[][]) {
  app.willAnswer(...answers);
  await app.learner.mutation(api.messages.edit, { message: (await lastOwn(app))._id, text });
  await app.replyEnds();
}

test("the new version and its reply take the place of the old ones", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yse.", reply("right", "", "Right."));

  await edits(app, " Yes. ", reply("right", "", "Right you are."));

  expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hi", "Let's begin. Is N normal?", "Yes.", "Right you are."]);
  expect(JSON.stringify(app.requests.at(-1)!.messages)).not.toMatch(/Yse|Right\./);
});

const SMALLER = asks(1, "How many cosets has N?", "Two.");
const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const ON_SECOND = asks(2, "Is a kernel normal?", "Always.");
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const measures = ({ learner }: App) => learner.action(api.measures.get);
/** The results that still stand. */
const standing = async (app: App) =>
  (await app.details()).parts.flatMap(({ results }) =>
    results.flatMap(({ answer, outcome, withdrawn }) => (withdrawn ? [] : [[answer, outcome]])),
  );

/** Sends a message whose reply is stopped once it has got this far. */
async function stopsAt(app: App, text: string, ...soFar: Step[]) {
  app.willAnswer([...soFar, 5000, "And so on."]);
  await app.send(text);
  await seconds(1);
  await app.stop();
}

test("the tutor gets the open question as it was before the old message", async () => {
  const app = await learnerWithQuestion();
  await app.says("Er.", reply("partial", SMALLER));
  await app.says("Three.", reply("wrong", ON_SECOND));
  const before = lastSent(app);

  await edits(app, "Two.", reply("right"));

  expect(lastSent(app)).toBe(before.replace("Three.", "Two."));
});

test("a right answer that is edited is withdrawn, and the new one isn't counted", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);

  await edits(app, "Yes, by its cosets.", reply("right"));

  expect(await standing(app)).toEqual([["Yes, by its cosets.", "not_counted"]]);
  expect(await app.details()).toMatchObject({
    estimate: 0.2,
    counted: 0,
    parts: [{ state: "shaky", results: [{ withdrawn: true, withdrawnBy: "edit" }, { replySeen: true }] }, {}],
  });
  expect((await app.read()).flatMap(({ result }) => (result ? [result.outcome] : []))).toEqual(["not_counted"]);
});

test("a Concept that the old answer mastered is no longer mastered", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);

  await edits(app, "Yes, as its index is 2.", reply("right"));

  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"]]);
});

test.each<[Kind, string[][]]>([
  ["right", [["Now this.", "not_counted"]]],
  ["wrong", [["Now this.", "not_counted"]]],
  ["wants_answer", [["Now this.", "not_counted"]]],
  ["asks_fact", []],
])("a wrong answer edited to one that is %s has no result that counts", async (kind, logged) => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", SMALLER));

  await edits(app, "Now this.", reply(kind));

  expect(await standing(app)).toEqual(logged);
  expect((await app.details()).counted).toBe(0);
});

test("nor do the answers after it to the same question, but those to the next one do", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", SMALLER));
  await edits(app, "Yes.", reply("right_no_reason"));
  await app.says("By its cosets.", reply("right", ON_FIRST));
  expect(await standing(app)).toEqual([["Yes.\n\nBy its cosets.", "not_counted"]]);

  await app.says("Yes, its index is 2.", reply("right"));
  expect((await standing(app)).at(-1)).toEqual(["Yes, its index is 2.", "pass"]);
});

test("a question that is edited stays a question, and the answer after it counts", async () => {
  const app = await learnerWithQuestion();
  await app.says("What is a cost?", reply("asks_fact"));
  await edits(app, "What is a coset?", reply("asks_fact"));
  await app.says("Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);
});

test.each<Kind>(["right", "wrong"])("an answer in place of a question isn't counted if it is %s", async (kind) => {
  const app = await learnerWithQuestion();
  await app.says("What is a coset?", reply("asks_fact"));
  await edits(app, "Yes.", reply(kind));
  expect(await standing(app)).toEqual([["Yes.", "not_counted"]]);
});

test("a question in place of an answer doesn't let the next answer count", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", SMALLER));
  await edits(app, "What is a coset?", reply("asks_fact"));
  await app.says("Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "not_counted"]]);
});

test("a message with no question open is edited, and the answer to the new reply's question counts", async () => {
  const app = await learnerWithQuestion();
  await edits(app, "Hello", reply("other", ON_FIRST));
  await app.says("Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);
});

test("once a stopped reply has shown anything, the new answer isn't counted", async () => {
  const app = await learnerWithQuestion();
  await stopsAt(app, "No.", judged("wrong"), "Not so, ");
  await edits(app, "Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "not_counted"]]);
});

test("a reply stopped before its first word lets the new answer count, unless its result was there to see", async () => {
  const app = await learnerWithQuestion();
  await stopsAt(app, "Er.", judged("partial"));
  expect((await app.read()).at(-1)).toMatchObject({ role: "tutor", shown: "", status: "stopped" });
  await edits(app, "Yes.", reply("right", ON_SECOND));
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);

  await stopsAt(app, "Never.", judged("wrong"));
  await edits(app, "Always.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "pass"], ["Always.", "not_counted"]]);
});

test("an answer that got no reply counts as normal once it is edited, but not if an earlier version got one", async () => {
  const app = await learnerWithQuestion();
  const again = async (text: string, answer: Step[]) => {
    app.willAnswer(answer);
    await app.learner.mutation(api.messages.sendAgain, { message: (await lastOwn(app))._id, text });
    await app.replyEnds();
  };
  await app.says("Yse.", [{ message: "Busy." }]);
  await again("Yes.", reply("right", ON_SECOND));
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);

  await app.says("Never.", reply("wrong"));
  await edits(app, "Alwasy.", [{ message: "Busy." }]);
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Alwasy.", status: "waiting" });
  await again("Always.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "pass"], ["Always.", "not_counted"]]);
});

test("a message can be edited more than once, and each result but the last is withdrawn", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", SMALLER));
  await edits(app, "Er.", reply("wrong", SMALLER));
  await edits(app, "Yes.", reply("right"));
  expect(await standing(app)).toEqual([["Yes.", "not_counted"]]);
  expect(await app.read()).toHaveLength(4);
});

test("a Thread that had moved on to the next Concept comes back", async () => {
  const app = await learnerWithQuestion({ lead: "tutor" });
  await app.addConcept("Kernels", [{ n: 150, printed: "138", text: "What goes to the identity." }]);
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes, its index is 2.", reply("right", asks(1, "What is a kernel?", "What goes to e.")));
  expect((await app.concept()).name).toBe("Kernels");

  await edits(app, "No.", reply("wrong", SMALLER));

  expect((await app.concept()).name).toBe("Normal subgroup");
  expect(lastSent(app)).toContain("Is A3 normal in S3?");
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"], ["Kernels", "not_started"]]);
  expect((await standing(app)).at(0)).toEqual(["Yes.", "pass"]);
});

test("so does one that had moved because the old message asked for another Concept", async () => {
  const app = await learnerWithQuestion();
  await app.addConcept("Rings", [{ n: 200, printed: "188", text: "A ring has two operations." }]);
  await app.says("On to rings.", [finds({ concept: "Rings" })], reply("other", asks(1, "What is a ring?")));
  expect((await app.concept()).name).toBe("Rings");

  await edits(app, "Yes.", reply("right"));

  expect((await app.concept()).name).toBe("Normal subgroup");
  expect(await standing(app)).toEqual([["Yes.", "not_counted"]]);
  expect(JSON.stringify(app.requests.at(-1)!.messages)).not.toContain("two operations");
});

test("what the old reply explained is no longer taken as explained", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  expect((await app.concept()).parts).toMatchObject([{ state: "shown" }, {}]);
  await edits(app, "What is a coset?", reply("asks_fact"));
  expect((await app.concept()).parts).toMatchObject([{ state: "untouched" }, {}]);
  expect(await app.isAsking()).toBe(true);
});

test("a Concept that the old message began is begun again, and one chosen since waits for the next message", async () => {
  const app = await learnerWithQuestion();
  const page = (n: number) => [{ n, printed: `${n}`, text: `Page ${n}.` }];
  const [rings, fields] = [await app.addConcept("Rings", page(200)), await app.addConcept("Fields", page(300))];
  const chooses = (concept: typeof rings) => app.learner.mutation(api.threads.workOn, { concept, thread: app.thread });
  await chooses(rings);
  await app.says("Let's go", reply("other", asks(1, "What is a ring?")));
  await chooses(fields);

  await edits(app, "Let's begin", reply("other", asks(1, "What is a ring?")));

  expect((await app.concept()).name).toBe("Rings");
  expect(lastSent(app)).toContain("Page 200.");
  await app.says("Go on", reply("other"));
  expect((await app.concept()).name).toBe("Fields");
});

test("what the Learner corrected after the old reply holds", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", SMALLER));
  await app.learner.mutation(api.learnerModel.correct, { concept: (await app.concept())._id, says: "i_know_this" });
  await edits(app, "Er, no.", reply("wrong"));
  expect(await app.statuses()).toEqual([["Normal subgroup", "mastered"]]);
});

test("the model gets only the new version, also if the Thread was shortened when the old one was sent", async () => {
  const app = await learnerWithQuestion();
  const long = "So it goes. ".repeat(750);
  let size = 0;
  for (let i = 0; JSON.stringify(app.requests.at(-1)).length > size; i++) {
    size = JSON.stringify(app.requests.at(-1)).length;
    await app.says(`Old ${i}.`, reply("other", "", `Gone ${i}. ${long}`));
  }
  const [{ messages }, last] = [app.requests.at(-1)!, await lastOwn(app)];

  await edits(app, "New.", reply("other", "", "Fine."));

  const sent = app.requests.at(-1)!.messages;
  expect(sent.slice(0, -1)).toEqual(messages.slice(0, -1));
  expect(sent.at(-1)!.text).toBe(messages.at(-1)!.text.replace(last.shown, "New."));
  // Nor does a later shortening bring it back.
  const isWhole = () => app.requests.at(-1)!.messages.some(({ text }) => text.includes("<learner>\nNew.\n"));
  for (let i = 0; isWhole() && i < 40; i++) await app.says(`Later ${i}.`, reply("other", "", long));
  const text = JSON.stringify(app.requests.at(-1));
  expect(text).toContain("- New.");
  expect(text).not.toContain(last.shown);
});

test("an edit that has the Thread shortened leaves the old version out", async () => {
  const app = await learnerWithQuestion();
  const restarts = async () => (await app.t.run((ctx) => ctx.db.query("restarts").collect())).length;
  let [before, after] = [0, 0];
  for (let i = 0; after === before && i < 40; i++) {
    // Only the last one is very long, so that it is what makes the difference.
    if (i > 0) await edits(app, `Short ${i}.`, reply("other", "", "So it goes. ".repeat(750)));
    await app.says(`Old ${i}.`, reply("other", "", `Gone ${i}.`));
    before = await restarts();
    await edits(app, `New ${i}. ${"So it goes. ".repeat(1600)}`, reply("other", "", "Fine."));
    after = await restarts();
  }
  expect(after).toBeGreaterThan(before);
  expect(JSON.stringify(app.requests.at(-1)!.messages)).not.toMatch(/Old|Gone/);
});

test("a mistake that the tutor admitted to the old message stays withdrawn, and its question can give a result", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes, by its cosets.", reply("wrong"));
  await app.says("But that is right!", [judged("pushback", { misjudged: true }), "You are right."]);
  expect(await standing(app)).toEqual([]);

  await edits(app, "But that was right!", reply("pushback"));
  expect(await standing(app)).toEqual([]);
  expect((await measures(app)).withdrawn).toEqual({ count: 1, of: 1 });

  await app.says("No.", reply("wrong"));
  expect(await standing(app)).toEqual([["No.", "miss"]]);
});

test("a mistake admitted again after the edit withdraws no other result", async () => {
  const app = await learnerWithQuestion();
  const admits = [judged("pushback", { misjudged: true }), "You are right."];
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Never.", reply("wrong"));
  await app.says("Tht is right!", admits);
  await edits(app, "Thta is right!", admits);
  await edits(app, "That is right!", admits);
  expect(await standing(app)).toEqual([["Yes.", "pass"]]);

  // In reply to the next message, it can admit another.
  await app.says("Both are!", admits);
  expect(await standing(app)).toEqual([]);
});

test("a dispute by the button still withdraws its result after an edit that got no reply", async () => {
  const app = await learnerWithQuestion();
  const admits = [judged("pushback", { misjudged: true }), "You are right."];
  await app.says("Yes.", reply("right", ON_SECOND));
  const { _id: disputed } = (await app.read()).at(-1)!;
  await app.says("Never.", reply("wrong"));
  await app.says("Tht is right!", admits);
  await edits(app, "That is right!", [{ message: "Busy." }]);

  app.willAnswer(admits);
  await app.learner.mutation(api.flags.flag, { reply: disputed, reason: "judged_wrongly" });
  await app.replyEnds();

  expect(await standing(app)).toEqual([]);
});

test("the measures count neither the withdrawal by an edit nor what the old message did", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  expect(await measures(app)).toMatchObject({ justTellMe: { count: 1, of: 1 }, withdrawn: { count: 0, of: 1 } });

  await edits(app, "Yes.", reply("right"));

  const none = { count: 0, of: 0 };
  expect(await measures(app)).toMatchObject({
    passedAfterExplanation: none,
    justTellMe: { count: 0, of: 1 },
    limitReached: { count: 0, of: 1 },
    withdrawn: { count: 0, of: 1 },
  });
  const log = await app.log();
  expect(log.filter(({ type }) => (type as string) === "withdrawal")).toMatchObject([{ by: "edit" }, { by: "edit" }]);
});

test("an answer edited after its reply isn't the next one after an explanation", async () => {
  const app = await learnerWithQuestion();
  await app.says("Just tell me", reply("wants_answer"));
  await app.says("Again", reply("other", ON_FIRST));
  await app.says("No.", reply("wrong"));
  await edits(app, "Yes.", reply("right"));
  expect((await measures(app)).passedAfterExplanation).toEqual({ count: 0, of: 0 });
});

test("a reported reply that is replaced stays on record, with its Thread", async () => {
  const app = await learnerWithQuestion();
  const { _id: old } = (await app.read()).at(-1)!;
  await app.learner.mutation(api.flags.flag, { reply: old, reason: "not_helpful" });
  await edits(app, "Hello", reply("other"));

  const kept = await app.t.run((ctx) => ctx.db.query("flaggedReplies").collect());
  expect(kept).toMatchObject([{ thread: app.thread, message: old, reply: { shown: "Let's begin. Is N normal?" } }]);
  expect((await app.read()).at(-1)!.flagged).toBeUndefined();
  expect(await app.learner.query(api.flags.exported, { reply: old })).toMatchObject({
    repliedAt: expect.any(Number) as number,
    reasons: ["not_helpful"],
  });
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.query(api.flags.exported, { reply: old })).rejects.toThrow("doesn't exist");
});

test("deleting the Thread offers a replaced reply that was reported, and takes it away too", async () => {
  const app = await learnerWithQuestion();
  const { thread } = app;
  const { _id: old } = (await app.read()).at(-1)!;
  await app.learner.mutation(api.flags.flag, { reply: old, reason: "not_helpful" });
  await edits(app, "Hello", reply("other"));
  const { _id: now } = (await app.read()).at(-1)!;
  await app.learner.mutation(api.flags.flag, { reply: now, reason: "not_helpful" });

  expect(await app.learner.action(api.flags.inThread, { thread })).toEqual([old, now]);
  await app.learner.mutation(api.threads.remove, { thread });
  await seconds(5);
  expect(await app.t.run((ctx) => ctx.db.query("flaggedReplies").collect())).toEqual([]);
});

test("only the last message can be edited, and not while a reply is written", async () => {
  const app = await learnerWithQuestion();
  const first = await lastOwn(app);
  expect(first.canEdit).toBe(true);
  const edit = (message: typeof first._id, text = "New") => app.learner.mutation(api.messages.edit, { message, text });
  await expect(edit((await app.read()).at(-1)!._id)).rejects.toThrow("can't be edited");
  await expect(edit(first._id, " ")).rejects.toThrow("Write a message first.");
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.mutation(api.messages.edit, { message: first._id, text: "New" })).rejects.toThrow("doesn't exist");

  app.willAnswer([judged("other"), "So ", 2000, "it goes."]);
  await app.send("Go on");
  await seconds(1);
  expect((await app.read()).map(({ canEdit }) => canEdit)).toEqual([undefined, undefined, undefined, undefined]);
  await expect(edit((await lastOwn(app))._id)).rejects.toThrow("Wait until the tutor has finished");
  await app.replyEnds();

  expect((await app.read()).map(({ canEdit }) => canEdit)).toEqual([undefined, undefined, true, undefined]);
  await expect(edit(first._id)).rejects.toThrow("can't be edited");
});

test("the message that Judged me wrongly sends can't be edited", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong"));
  app.willAnswer(reply("pushback"));
  await app.learner.mutation(api.flags.flag, { reply: (await app.read()).at(-1)!._id, reason: "judged_wrongly" });
  await app.replyEnds();

  const { _id: message, canEdit } = await lastOwn(app);
  expect(canEdit).toBeUndefined();
  await expect(app.learner.mutation(api.messages.edit, { message, text: "No" })).rejects.toThrow("can't be edited");
});

test("a message from before the app kept the Thread's state can't be edited", async () => {
  const app = await learnerWithQuestion();
  await app.t.run((ctx) => ctx.db.patch(app.thread, { before: undefined }));
  const { _id: message, canEdit } = await lastOwn(app);
  expect(canEdit).toBeUndefined();
  await expect(app.learner.mutation(api.messages.edit, { message, text: "Hello" })).rejects.toThrow("can't be edited");
});
