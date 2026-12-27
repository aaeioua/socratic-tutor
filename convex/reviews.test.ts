// Reviews from the line that offers one to the last question, by a clock that the test moves.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { Kind } from "./policy";
import { dayIn } from "./reviewDates";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const today = () => dayIn("UTC")(Date.now());
const comesOn = (day: string) => vi.setSystemTime(new Date(`${day}T12:00Z`));

/** A Learner who said that they know each of these Concepts, one a day from 1 January. Each is Due 90 days later. */
async function learnerWhoKnows(...names: string[]) {
  const app = await learnerInThread();
  const ids: Record<string, Id<"concepts">> = {};
  for (const [i, name] of names.entries()) {
    const n = 200 + i;
    ids[name] = await app.addConcept(name, [{ n, printed: `${n}`, text: `All that the book says about ${name}.` }]);
    vi.setSystemTime(Date.parse("2027-01-01T12:00Z") + i * 24 * 60 * 60 * 1000);
    await app.learner.mutation(api.learnerModel.correct, { concept: ids[name], says: "i_know_this" });
  }
  const { learner, project } = app;
  const review = {
    offer: () => learner.query(api.reviews.offer, { project, today: today() }),
    /** Presses the line, and waits for the first question. */
    async begin(...answers: Step[][]) {
      app.willAnswer(...answers);
      app.thread = await learner.mutation(api.reviews.begin, { project, today: today() });
      await app.replyEnds();
    },
    hasMore: () => learner.query(api.reviews.hasMore, { thread: app.thread, today: today() }),
    /** Presses "Five more", and waits for the next question. */
    async goOn(...answers: Step[][]) {
      app.willAnswer(...answers);
      await learner.mutation(api.reviews.goOn, { thread: app.thread, today: today() });
      await app.replyEnds();
    },
    /** How far the Review has got. */
    place: async () => (await learner.query(api.threads.get, { thread: app.thread })).review,
    /** What came of the answers. */
    reviewed: async () => (await app.log()).flatMap(({ type, kind, outcome }) => (type === "result" ? [[kind, outcome]] : [])),
    lastSent: () => app.requests.at(-1)!.messages.at(-1)!.text,
  };
  return Object.assign(app, { ids, ...review });
}

const question = (about: string) => asks(1, `What of ${about}?`);
const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];

test("up to five Concepts are offered once they are Due, without saying that there are more", async () => {
  const app = await learnerWhoKnows("A", "B", "C", "D", "E", "F");
  expect(await app.offer()).toBeNull();
  comesOn("2027-04-01");
  expect(await app.offer()).toEqual({ count: 1 });
  comesOn("2027-05-01");
  expect(await app.offer()).toEqual({ count: 5 });
});

test("a Review passed at once takes six requests for five questions, the longest Due first", async () => {
  const app = await learnerWhoKnows("A", "B", "C", "D", "E", "F");
  comesOn("2027-05-01");

  await app.begin(reply("other", question("A"), "What of A?"));
  // The Learner sees only the tutor's words.
  expect((await app.read()).map(({ role, shown }) => [role, shown])).toEqual([["tutor", "What of A?"]]);
  expect(await app.place()).toEqual({ n: 1, of: 5, isDone: false });
  for (const [i, name] of ["B", "C", "D", "E"].entries()) {
    await app.says("Because.", reply("right", question(name)));
    expect(await app.concept()).toMatchObject({ name });
    expect(await app.place()).toEqual({ n: i + 2, of: 5, isDone: false });
  }
  await app.says("Because.", reply("right"));

  expect(app.requests).toHaveLength(6);
  expect((await app.reviewed()).join(" ")).toBe("right,pass right,pass right,pass right,pass right,pass");
  expect(await app.place()).toMatchObject({ isDone: true });
  expect(await app.isAsking()).toBe(false);
  // The other Part of each is still Due.
  expect(await app.offer()).toEqual({ count: 5 });
});

/** The same Learner in a Review on the day when all of these are Due, with its first question open. */
async function learnerInReview(...names: string[]) {
  const app = await learnerWhoKnows(...names);
  comesOn("2027-05-01");
  await app.begin(reply("other", question(names[0]!)));
  return app;
}
type App = Awaited<ReturnType<typeof learnerInReview>>;

/** What the details of a Concept say of its first Part, and when that is next to be reviewed. */
async function firstPart(app: App, name: string) {
  const concept = (await app.learner.query(api.concepts.list, { project: app.project })).find((one) => one.name === name)!;
  const date = concept.reviewDates?.find(({ part }) => part === `${name}, one`);
  return [concept.status, date?.on === undefined ? "missed" : date.on <= today() ? "due" : date.on - today()];
}
/** What the tutor is told to do for a message of this kind. */
const rowFor = (app: App, kind: Kind) => new RegExp(`^${kind}: .*$`, "m").exec(app.lastSent())![0];

test("a miss is recovered by a fresh question after a hint, and the Review leaves the Concept's other Parts alone", async () => {
  const app = await learnerWhoKnows("A", "B");
  // One answer more than their word, or the pass to come wouldn't be enough to master it again.
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["A"]! });
  await app.says("Ask me", reply("other", asks(2, "What is A for?")));
  await app.says("For this.", reply("right"));
  comesOn("2027-05-01");
  await app.begin(reply("other", question("A")));
  await app.says("No.", reply("wrong", asks(1, "And in this case?")));
  expect(await firstPart(app, "A")).toEqual(["learning", "missed"]);
  await app.says("Ah, so it does.", reply("right", asks(1, "And what of another A?")));
  expect(await app.place()).toMatchObject({ n: 1 });
  expect(await app.concept()).toMatchObject({ name: "A" });

  await app.says("The same.", reply("right", question("B")));

  expect(await firstPart(app, "A")).toEqual(["mastered", 7]);
  expect(await app.place()).toEqual({ n: 2, of: 2, isDone: false });
  expect(await app.concept()).toMatchObject({ name: "B" });
});

test("after a full explanation the Review goes on, and the Part stays on offer", async () => {
  const app = await learnerInReview("A", "B");
  for (const answer of ["No.", "Never."]) await app.says(answer, reply("wrong", asks(1, "And here?")));
  await app.says("Not here.", reply("wrong", question("B"), "It is so, because of this. Now B?"));
  expect(await app.concept()).toMatchObject({ name: "B" });
  expect(await firstPart(app, "A")).toEqual(["learning", "missed"]);

  // An answer to the next question isn't one after an explanation.
  await app.says("Because.", reply("right"));
  expect((await app.reviewed()).at(-1)).toEqual(["right", "pass"]);
  expect(await app.place()).toMatchObject({ isDone: true });

  // The missed Part comes before one that is Due.
  app.willAnswer(reply("other", question("A")));
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
  await app.replyEnds();
  expect(await app.concept()).toMatchObject({ name: "A" });
  expect(app.lastSent()).toMatch(/on part 1 of "A", which the Review asks about.*\n- What of A\? \(answered wrongly/);
});

test("\"Just tell me\" goes on to the next Concept and leaves the Part Due", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Just tell me", reply("wants_answer", question("B"), "It is so. Now B?"));
  expect(await app.reviewed()).toEqual([["wants_answer", "not_counted"]]);
  expect(await firstPart(app, "A")).toEqual(["mastered", "due"]);
  expect(await app.place()).toMatchObject({ n: 2 });
  await app.says("Just tell me", reply("wants_answer", asks(1, "One more?"), "It is so. The Review is done."));
  // Whatever the tutor writes, nothing is open once it is done.
  expect(await app.isAsking()).toBe(false);
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a right answer without a reason leaves the Part Due", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Yes.", reply("right_no_reason"));
  await app.says("No idea why.", reply("dont_know", question("B")));
  expect(await app.reviewed()).toEqual([["right_no_reason", "not_counted"]]);
  expect(await firstPart(app, "A")).toEqual(["mastered", "due"]);
  expect(await app.concept()).toMatchObject({ name: "B" });
});

test("not knowing gets a hint, and not an explanation as for something new", async () => {
  const app = await learnerInReview("A", "B");
  await app.t.run(async (ctx) => {
    const { parts } = (await ctx.db.get(app.ids["A"]!))!;
    await ctx.db.patch(app.ids["A"]!, { parts: parts.slice(0, 1) });
  });
  await app.says("No.", reply("wrong", asks(1, "And here?")));
  await app.says("I give up", reply("wants_answer", question("B")));
  await app.says("Because.", reply("right"));
  await app.begin(reply("other", question("A")));
  await app.says("I don't know.", reply("dont_know", asks(1, "How does it begin?")));
  expect(await app.isAsking()).toBe(true);
  await app.says("Like this.", reply("right", asks(1, "And what of another A?")));
  await app.says("The same.", reply("right"));
  expect((await firstPart(app, "A"))[1]).toBe(7);
});

test.each<[Kind, string]>([
  ["asks_fact", "What is a coset?"],
  ["asks_why", "Why is that so?"],
  ["pushback", "I don't agree."],
  ["other", "Give me a minute."],
])("a message on the side that %s is answered, and the question stays open", async (kind, text) => {
  const app = await learnerInReview("A", "B");
  await app.says(text, reply(kind));
  expect(await app.isAsking()).toBe(true);
  expect(await app.place()).toMatchObject({ n: 1 });
  await app.says("Because.", reply("right", question("B")));
  expect(await app.place()).toMatchObject({ n: 2 });
});

test("the Review stays with its Concepts when the tutor looks for another", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Let's do B instead", [finds({ concept: "B" })], reply("other"));
  expect(await app.concept()).toMatchObject({ name: "A" });
  expect(await app.isAsking()).toBe(true);
  expect(app.lastSent()).toContain("Work on this");
});

test("\"Work on this\" opens a Thread of its own", async () => {
  const app = await learnerInReview("A", "B");
  const other = await app.learner.mutation(api.threads.workOn, { concept: app.ids["B"]!, thread: app.thread });
  expect(other).not.toBe(app.thread);
  expect(await app.learner.query(api.threads.get, { thread: other })).toMatchObject({ chosen: { name: "B" }, lead: "learner" });
  expect((await app.learner.query(api.threads.get, { thread: app.thread })).chosen).toBeUndefined();
});

test("the tutor always leads", async () => {
  const app = await learnerInReview("A");
  await expect(app.setLead("learner")).rejects.toThrow("the tutor always leads");
});

/** Sends a message whose reply is stopped once it has got this far. */
async function stopsAt(app: App, text: string, ...soFar: Step[]) {
  app.willAnswer([...soFar, 5000, "And so on."]);
  await app.send(text);
  await seconds(1);
  await app.stop();
}

test("after a stopped reply, the Review goes on from the question that comes next", async () => {
  const app = await learnerInReview("A", "B", "C");
  await stopsAt(app, "Because.", judged("right"), "Right. Now ");
  expect(await app.reviewed()).toEqual([["right", "pass"]]);
  expect(await app.place()).toMatchObject({ n: 2 });
  expect(await app.isAsking()).toBe(false);

  await app.says("Go on", reply("other", question("B")));
  expect(rowFor(app, "other")).toMatch(/fresh question on part 1/);
  await app.says("Because.", reply("right", question("C")));
  await stopsAt(app, "Because.", judged("right"), "Right. ");
  expect(await app.place()).toEqual({ n: 3, of: 3, isDone: true });
});

test("the first reply can be stopped, and the Learner's next message has the question asked", async () => {
  const app = await learnerWhoKnows("A");
  comesOn("2027-05-01");
  app.willAnswer([judged("other"), "Let's see. ", 5000, "And so on."]);
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
  await seconds(1);
  await app.stop();
  await app.says("Go on", reply("other", question("A")));
  await app.says("Because.", reply("right"));
  expect(await firstPart(app, "A")).toEqual(["mastered", 180]);
});

test("a reply that a crash cut off is written again, also the first one", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const app = await learnerWhoKnows("A", "B");
  comesOn("2027-05-01");
  await app.begin(["Let's", { breakOff: true }], reply("other", question("A"), "What of A?"));
  expect((await app.read()).map(({ shown }) => shown)).toEqual(["What of A?"]);
  await app.says("Because.", [judged("right"), "Right", { breakOff: true }], reply("right", question("B")));
  expect(await app.reviewed()).toEqual([["right", "pass"]]);
  expect(await app.place()).toMatchObject({ n: 2 });
});

test("a Review that got no first question can be begun again, or by writing something", async () => {
  const app = await learnerWhoKnows("A");
  comesOn("2027-05-01");
  await app.begin([{ message: "The model is busy." }]);
  const [waiting, ...others] = await app.read();
  expect(others).toEqual([]);
  expect(waiting).toMatchObject({ beginsReview: true, status: "waiting", problem: { message: "The model is busy." } });
  expect(await app.offer()).toEqual({ count: 1, unfinished: true });

  app.willAnswer([{ message: "The model is still busy." }]);
  await app.learner.mutation(api.messages.sendAgain, { message: waiting!._id, text: "" });
  await app.replyEnds();
  await app.says("Hello?", reply("other", question("A"), "What of A?"));
  expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hello?", "What of A?"]);
  expect(await app.isAsking()).toBe(true);
});

test("the line goes on with a Review that isn't finished, without what was answered in another Thread since", async () => {
  const app = await learnerInReview("A", "B", "C", "D");
  await app.says("Because.", reply("right", question("B")));
  expect(await app.offer()).toEqual({ count: 3, unfinished: true });
  const review = app.thread;

  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["C"]! });
  await app.says("Ask me", reply("other", question("C")));
  await app.says("Because.", reply("right"));
  expect(await app.offer()).toEqual({ count: 2, unfinished: true });

  comesOn("2027-05-20");
  expect(await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() })).toBe(review);
  app.thread = review;
  await app.says("Because.", reply("right", question("D")));
  expect(await app.concept()).toMatchObject({ name: "D" });
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a Review is over once the Learner takes back that they know the rest", async () => {
  const app = await learnerInReview("A", "B");
  for (const concept of Object.values(app.ids)) {
    await app.learner.mutation(api.learnerModel.correct, { concept, says: "i_dont_know_this" });
  }
  expect(await app.offer()).toBeNull();
  await expect(app.learner.mutation(api.reviews.begin, { project: app.project, today: today() })).rejects.toThrow("nothing to review");
});

test("an edited answer takes the Review back to its question, and the new one isn't counted", async () => {
  const app = await learnerInReview("A");
  await app.says("Becuase.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
  app.willAnswer(reply("wrong", asks(1, "And here?")));
  const message = (await app.read()).findLast(({ role }) => role === "learner")!._id;
  await app.learner.mutation(api.messages.edit, { message, text: "Never." });
  await app.replyEnds();
  expect(await app.place()).toEqual({ n: 1, of: 1, isDone: false });
  expect(await firstPart(app, "A")).toEqual(["mastered", "due"]);
});

test("an answer in a Review whose photo was misread leaves its Part Due, and the Review where it is", async () => {
  const app = await learnerInReview("A", "B");
  await app.saysWithPhoto("Because.", reply("right", question("B")));
  expect(await firstPart(app, "A")).toEqual(["mastered", 180]);
  const misread = async () => {
    const { _id } = (await app.read()).findLast(({ result }) => result)!;
    await app.learner.mutation(api.messages.photoWasMisread, { reply: _id });
  };

  await misread();

  expect(await firstPart(app, "A")).toEqual(["mastered", "due"]);
  expect(await app.concept()).toMatchObject({ name: "B" });
  expect(await app.place()).toEqual({ n: 2, of: 2, isDone: false });

  // The last question, which stays open after a miss.
  await app.saysWithPhoto("No.", reply("wrong", asks(1, "And here?")));
  expect(await firstPart(app, "B")).toEqual(["learning", "missed"]);
  await misread();
  expect(await app.isAsking()).toBe(true);
  await app.says("Because.", reply("right", question("another B")));
  expect(await firstPart(app, "B")).toEqual(["mastered", "due"]);
  // Only the answer to a fresh question counts.
  await app.says("Again.", reply("right"));
  expect(await firstPart(app, "B")).toEqual(["mastered", 180]);
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("once the Review is done, the Learner can still write, and nothing more is asked", async () => {
  const app = await learnerInReview("A");
  await app.says("Because.", reply("right"));
  await app.says("Another one?", reply("other", asks(1, "What of A again?")));
  expect(await app.isAsking()).toBe(false);
  expect(rowFor(app, "other")).toContain("ask no question");
  await app.says("Why is it so?", reply("asks_why"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a judgement that the Learner disputes is withdrawn, and the Review goes on where it was", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Just so.", reply("wrong", asks(1, "And here?")));
  app.willAnswer([judged("pushback", { misjudged: true }), "You are right."]);
  await app.learner.mutation(api.flags.flag, { reply: (await app.read()).at(-1)!._id, reason: "judged_wrongly" });
  await app.replyEnds();
  expect(await firstPart(app, "A")).toEqual(["mastered", "due"]);
  expect(await app.isAsking()).toBe(true);
  expect(await app.place()).toMatchObject({ n: 1 });
});

test("the first reply judged nothing, so that can't be disputed", async () => {
  const app = await learnerInReview("A");
  const reply = (await app.read())[0]!._id;
  await expect(app.learner.mutation(api.flags.flag, { reply, reason: "judged_wrongly" })).rejects.toThrow("hasn't judged");
  await app.learner.mutation(api.flags.flag, { reply, reason: "not_helpful" });
});

test("a shortened Review goes on where it was, and says what was asked", async () => {
  const app = await learnerInReview("A", "B", "C");
  await app.says("Because.", reply("right", question("B")));
  const long = "So it goes. ".repeat(900);
  const sizeNow = () => app.requests.at(-1)!.messages.map(({ text }) => text).join("").length;
  for (let before = 0; sizeNow() >= before; ) {
    before = sizeNow();
    await app.says("Hm.", [judged("other"), long]);
  }
  const sent = app.requests.at(-1)!.messages.map(({ text }) => text).join("");
  expect(sent).toContain("What of A? (answered rightly)");
  expect(sent).toContain("All that the book says about B.");
  await app.says("Because.", reply("right", question("C")));
  expect(await app.concept()).toMatchObject({ name: "C" });
  expect(await app.place()).toMatchObject({ n: 3 });
});

test("the tutor gets the pages of the Concept, and the questions on the Part from other Threads", async () => {
  const app = await learnerWhoKnows("A");
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["A"]! });
  await app.says("Ask me", reply("other", asks(1, "Is every A so?")));
  await app.says("Another", reply("other", asks(2, "What is A for?")));
  comesOn("2027-05-01");
  await app.begin(reply("other", question("A")));
  expect(app.lastSent()).toContain("All that the book says about A.");
  const record = /<learner_record>[^]*<\/learner_record>/.exec(app.lastSent())![0];
  const [onPart, otherwise] = record.split('on "A" otherwise');
  expect(onPart).toContain("Is every A so?");
  expect(onPart).not.toContain("What is A for?");
  expect(otherwise).toContain("What is A for?");
});

test("the list of Threads has the Reviews after the others, the last one begun first", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Just tell me", reply("wants_answer", question("B")));
  await app.says("Just tell me", reply("wants_answer"));
  const first = app.thread;
  comesOn("2027-05-02");
  await app.begin(reply("other", question("A")));
  // Writing in a Review or going on with it doesn't change its place.
  comesOn("2027-05-03");
  app.thread = first;
  await app.says("Thanks", reply("other"));
  await app.goOn(reply("other", question("A")));
  const threads = await app.learner.query(api.threads.list, { project: app.project });
  expect(threads.map(({ title, isReview }) => [title, isReview])).toEqual([
    ["Normal Subgroups", undefined],
    ["Review, 2 May 2027", true],
    ["Review, 1 May 2027", true],
  ]);
});

test("what is answered in another Thread before the Review asks it isn't asked again", async () => {
  const app = await learnerInReview("A", "B", "C");
  await stopsAt(app, "Because.", judged("right"), "Right. ");
  const review = app.thread;
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["B"]! });
  await app.says("Ask me", reply("other", question("B")));
  await app.says("Because.", reply("right"));
  expect(await app.offer()).toEqual({ count: 1, unfinished: true });

  app.thread = review;
  await app.says("Go on", reply("other", question("C")));
  expect(await app.concept()).toMatchObject({ name: "C" });
  expect(app.lastSent()).toContain("All that the book says about C.");
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a Review whose last question was answered in another Thread is done", async () => {
  const app = await learnerInReview("A", "B");
  await stopsAt(app, "Because.", judged("right"), "Right. ");
  const review = app.thread;
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["B"]! });
  await app.says("Ask me", reply("other", question("B")));
  await app.says("Because.", reply("right"));
  app.thread = review;
  await app.says("Go on", reply("other", question("B")));
  expect(await app.place()).toMatchObject({ isDone: true });
  expect(await app.isAsking()).toBe(false);
});

test("the tutor is told what was asked in another Thread while the Review was left", async () => {
  const app = await learnerInReview("A", "B");
  const review = app.thread;
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["A"]! });
  await app.says("Ask me", reply("other", asks(1, "Is every A so?")));
  app.thread = review;
  await app.says("No.", reply("wrong", asks(1, "And here?")));
  expect(app.lastSent()).toContain("- Is every A so?");
  await app.says("Yes.", reply("right", asks(1, "And what of another A?")));
  expect(app.lastSent()).not.toContain("- Is every A so?");
});

test("the line goes on with the Review begun last, also after the Learner's day went back", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Just tell me", reply("wants_answer", question("B")));
  await app.says("Just tell me", reply("wants_answer"));
  expect(await app.place()).toMatchObject({ isDone: true });
  const on = { project: app.project, today: today() - 1 };
  app.willAnswer(reply("other", question("A")));
  const second = await app.learner.mutation(api.reviews.begin, on);
  app.thread = second;
  await app.replyEnds();
  expect(await app.learner.query(api.reviews.offer, on)).toMatchObject({ unfinished: true });
  expect(await app.learner.mutation(api.reviews.begin, on)).toBe(second);
});

test("a first reply that is stopped before its first word can be begun again", async () => {
  const app = await learnerWhoKnows("A");
  comesOn("2027-05-01");
  app.willAnswer([judged("other"), 5000, "What of A?"]);
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
  await seconds(1);
  await app.stop();
  const [waiting] = await app.read();
  expect(waiting).toMatchObject({ beginsReview: true, status: "waiting" });
  app.willAnswer(reply("other", question("A"), "What of A?"));
  await app.learner.mutation(api.messages.sendAgain, { message: waiting!._id, text: "" });
  await app.replyEnds();
  expect((await app.read()).map(({ shown }) => shown)).toEqual(["What of A?"]);
});

test("a Review left unfinished isn't lost when an earlier one goes on and is finished", async () => {
  const app = await learnerInReview("A", "B");
  await app.says("Just tell me", reply("wants_answer", question("B")));
  await app.says("Just tell me", reply("wants_answer"));
  const first = app.thread;
  await app.begin(reply("other", question("A")));
  const second = app.thread;
  expect(second).not.toBe(first);

  app.thread = first;
  await app.goOn(reply("other", asks(2, "What else of A?")));
  // The line goes on with the one that the Learner was in last.
  expect(await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() })).toBe(first);
  await app.says("Because.", reply("right", asks(2, "What else of B?")));
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });

  expect(await app.offer()).toEqual({ count: 2, unfinished: true });
  expect(await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() })).toBe(second);
});

test("a Part that was skipped because it was passed in another Thread can come in the next five", async () => {
  const app = await learnerInReview("A", "B");
  const review = app.thread;
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["B"]! });
  await app.says("Ask me", reply("other", question("B")));
  await app.says("Because.", reply("right"));
  app.thread = review;
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
  // Only the first Part of B is left to review.
  await app.t.run(async (ctx) => {
    for (const id of Object.values(app.ids)) {
      const { reviewDates = [] } = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { reviewDates: reviewDates.slice(0, 1) });
    }
  });
  comesOn("2028-05-01");
  await app.goOn(reply("other", question("B")));
  expect(await app.concept()).toMatchObject({ name: "B" });
  expect(rowFor(app, "other")).toMatch(/fresh question on part 1/);
});

test("the first reply of each five judged nothing, also after a message that got no reply", async () => {
  const app = await learnerInReview("A");
  await app.says("Because.", reply("right"));
  await app.says("Thanks", [{ message: "The model is busy." }]);
  await app.goOn(reply("other", asks(2, "What else of A?")));
  const replies = (await app.read()).filter(({ role }) => role === "tutor");
  expect(replies.map(({ judgesNothing }) => judgesNothing)).toEqual([true, undefined, true]);
});

const NAMES = ["A", "B", "C", "D", "E", "F", "G"];

/** The same Learner once they have passed the first five of these seven Concepts. */
async function learnerAfterFive() {
  const app = await learnerInReview(...NAMES);
  for (const name of ["B", "C", "D", "E"]) await app.says("Because.", reply("right", question(name)));
  expect(await app.hasMore()).toBe(false);
  await app.says("Because.", reply("right"));
  return app;
}

test("a Review that is done goes on in the same Thread with five more, in the same order", async () => {
  const app = await learnerAfterFive();
  const review = app.thread;
  expect(await app.hasMore()).toBe(true);
  // F and G are Due as long as the second Parts of A, B and C, which come first in the book.
  await app.goOn(reply("other", asks(2, "What else of A?"), "What else of A?"));

  expect((await app.read()).at(-1)).toMatchObject({ role: "tutor", shown: "What else of A?" });
  expect(await app.concept()).toMatchObject({ name: "A" });
  expect(rowFor(app, "other")).toMatch(/fresh question on part 2/);
  expect(await app.place()).toEqual({ n: 6, of: 10, isDone: false });
  expect(await app.hasMore()).toBe(false);
  expect(await app.offer()).toEqual({ count: 5, unfinished: true });
  for (const [i, name] of ["B", "C", "D", "E"].entries()) {
    await app.says("Because.", reply("right", asks(2, `What else of ${name}?`)));
    expect(await app.concept()).toMatchObject({ name });
    expect(await app.place()).toMatchObject({ n: i + 7, of: 10 });
  }
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });

  // It can be taken once more, for as many as there are.
  await app.goOn(reply("other", question("F")));
  expect(app.thread).toBe(review);
  expect(await app.concept()).toMatchObject({ name: "F" });
  expect(await app.place()).toEqual({ n: 11, of: 12, isDone: false });
  await app.says("Because.", reply("right", question("G")));
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a Part that was asked about isn't asked again in the same Review, but is at the next visit", async () => {
  const app = await learnerInReview("A");
  await app.says("Just tell me", reply("wants_answer"));
  expect(await app.hasMore()).toBe(true);
  await app.goOn(reply("other", asks(2, "What else of A?")));
  expect(rowFor(app, "other")).toMatch(/fresh question on part 2/);
  await app.says("Just tell me", reply("wants_answer"));
  expect(await app.place()).toMatchObject({ isDone: true });

  expect(await app.hasMore()).toBe(false);
  await expect(app.goOn()).rejects.toThrow("nothing more to review");
  expect(await app.offer()).toEqual({ count: 1 });
});

test("a Review can go on when the Learner comes back to it on a later day, with what is Due by then", async () => {
  const app = await learnerWhoKnows("A", "B");
  // Of B, nothing is Due yet.
  comesOn("2027-04-01");
  await app.begin(reply("other", question("A")));
  await app.says("Because.", reply("right"));
  comesOn("2027-04-02");
  await app.goOn(reply("other", asks(2, "What else of A?")));
  await app.says("Because.", reply("right", question("B")));
  expect(await app.concept()).toMatchObject({ name: "B" });
  await app.says("Because.", reply("right"));
  expect(await app.place()).toEqual({ n: 3, of: 3, isDone: true });
});

test("\"Five more\" pressed twice asks once, and only a Review has it", async () => {
  const app = await learnerInReview("A");
  await app.says("Because.", reply("right"));
  app.willAnswer(reply("other", asks(2, "What else of A?")));
  const review = { thread: app.thread, today: today() };
  await app.learner.mutation(api.reviews.goOn, review);
  await app.learner.mutation(api.reviews.goOn, review);
  await app.replyEnds();
  expect(await app.place()).toEqual({ n: 2, of: 2, isDone: false });

  app.thread = await app.learner.mutation(api.threads.workOn, { concept: app.ids["A"]! });
  expect(await app.hasMore()).toBe(false);
  await expect(app.goOn()).rejects.toThrow("isn't a Review");
});

test("a Review that went on without getting its question can be begun again there", async () => {
  const app = await learnerInReview("A");
  await app.says("Because.", reply("right"));
  await app.goOn([{ message: "The model is busy." }]);
  const waiting = (await app.read()).at(-1)!;
  expect(waiting).toMatchObject({ beginsReview: true, status: "waiting" });
  app.willAnswer(reply("other", asks(2, "What else of A?"), "What else of A?"));
  await app.learner.mutation(api.messages.sendAgain, { message: waiting._id, text: "" });
  await app.replyEnds();
  expect(await app.isAsking()).toBe(true);
  await app.says("Because.", reply("right"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("an answer that is edited after \"Five more\" goes back only to its own question", async () => {
  const app = await learnerInReview("A");
  await app.says("Because.", reply("right"));
  await app.goOn(reply("other", asks(2, "What else of A?")));
  await app.says("Becuase.", reply("right"));
  app.willAnswer(reply("wrong", asks(2, "And here?")));
  const message = (await app.read()).findLast(({ role }) => role === "learner")!._id;
  await app.learner.mutation(api.messages.edit, { message, text: "Never." });
  await app.replyEnds();
  expect(await app.place()).toEqual({ n: 2, of: 2, isDone: false });
});
