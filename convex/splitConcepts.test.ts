// Splitting a Concept, and undoing it: what the Learner sees of both halves, and what the Threads, Reviews
// and links do. What a Chapter does that teaches a half is in concepts.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { withConcepts } from "../tests/conceptMap";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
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

type App = Awaited<ReturnType<typeof learnerInThread>>;
type Map = Awaited<ReturnType<typeof withConcepts>>;
const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const today = () => dayIn("UTC")(Date.now());
const states = (record: Awaited<ReturnType<Map["record"]>>) => record.parts.map(({ text, state, results }) => [text, state, results.length]);
const stands = async (map: Map, name: string) => {
  const { status, estimate } = await map.record(name);
  return [status, Math.round(estimate * 100)];
};
const listed = async (map: Map, name: string) => (await map.list()).find(({ _id }) => _id === map.idOf(name))!;

/** Goes to a new Thread on a Concept, where one of its Parts is asked about. */
async function asksAbout(app: App, map: Map, name: string, part = 1) {
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: map.idOf(name) });
  await app.says("Go on.", reply("other", asks(part, `What of ${name}, ${part}?`)));
}

/** Answers questions on these Parts of a Concept, one after the other. */
async function answers(app: App, map: Map, name: string, ...given: [part: number, kind: Kind][]) {
  await asksAbout(app, map, name, given[0]![0]);
  for (const [i, [, kind]] of given.entries()) {
    const next = given[i + 1]?.[0];
    await app.says("So.", reply(kind, next === undefined ? "" : asks(next, `Question ${i + 2}?`)));
  }
}

async function start(...names: string[]) {
  const app = await learnerInThread();
  return { app, map: await withConcepts(app, ...names) };
}

describe("a mastered Concept", () => {
  test("gives two mastered ones, each with its Parts, their answers and review dates", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"], [2, "right"], [1, "right"]);
    expect(await stands(map, "A")).toEqual(["mastered", 97]);
    const { reviewDates } = await listed(map, "A");

    await map.split("A", [1], "New");
    for (const name of ["A", "New"]) expect(await stands(map, name)).toEqual(["mastered", 97]);
    expect(states(await map.record("A"))).toEqual([["one", "passed", 2]]);
    expect(states(await map.record("New"))).toEqual([["two", "passed", 1]]);
    expect([...(await listed(map, "A")).reviewDates!, ...(await listed(map, "New")).reviewDates!]).toEqual(reviewDates);
    expect(await map.record("A")).toMatchObject({ removed: [] });
    // The line of an old answer leads to the Concept that has its Part now.
    const lines = (await app.read()).flatMap(({ result }) => (result ? [result.concept] : []));
    expect(lines).toEqual([map.idOf("A"), map.idOf("New"), map.idOf("A")]);
  });

  test("is one again after an undo, with a miss on one half since", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"], [2, "right"], [1, "right"]);
    const before = [await map.list(), await map.record("A")];
    await map.split("A", [1], "New");
    await map.undo("A");
    expect([await map.list(), await map.record("A")]).toEqual(before);

    await map.split("A", [1], "Newer");
    await answers(app, map, "Newer", [1, "wrong"]);
    expect((await listed(map, "A")).status).toBe("mastered");
    expect((await listed(map, "Newer")).status).toBe("learning");
    await map.undo("A");
    expect(await map.names()).toEqual(["Taught", "A"]);
    expect(states(await map.record("A"))).toEqual([["one", "passed", 2], ["two", "shaky", 2]]);
    expect((await listed(map, "A")).status).toBe("learning");
  });
});

describe("a Concept that isn't mastered", () => {
  test("gives both halves its estimate, and later answers count for the half with their Part", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"]);
    await map.split("A", [1], "New");
    expect(await stands(map, "A")).toEqual(["learning", 58]);
    expect(await stands(map, "New")).toEqual(["not_started", 58]);

    await answers(app, map, "New", [1, "right"]);
    expect(await stands(map, "A")).toEqual(["learning", 58]);
    expect(await stands(map, "New")).toEqual(["learning", 87]);
    await answers(app, map, "A", [1, "wrong"]);
    expect(await stands(map, "New")).toEqual(["learning", 87]);
    // One, one and a miss, as if they had all been given to the whole.
    await map.undo("A");
    const { app: other, map: whole } = await start("A");
    await answers(other, whole, "A", [1, "right"], [2, "right"], [1, "wrong"]);
    expect(await stands(map, "A")).toEqual(await stands(whole, "A"));
  });

  test("can give one that is mastered, if only a Part of the other half was missing", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"], [1, "right"], [1, "right"]);
    await map.split("A", [1], "New");
    expect(await stands(map, "A")).toEqual(["mastered", 97]);
    expect(await stands(map, "New")).toEqual(["not_started", 97]);
    expect((await listed(map, "A")).reviewDates).toHaveLength(1);
    await answers(app, map, "New", [1, "right"]);
    expect((await listed(map, "New")).status).toBe("mastered");
  });

  test("has both estimates changed by withdrawing a result from before, as the whole's would have been", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [2, "right"], [1, "wrong"]);
    const thread = app.thread;
    await map.split("A", [1], "New");
    app.thread = thread;
    const [before] = [await stands(map, "New")];
    await app.says("I was right.", [judged("pushback", { misjudged: true }), "You were."]);
    expect(before[1]).toBeLessThan(58);
    expect(await stands(map, "A")).toEqual(["not_started", 58]);
    expect(await stands(map, "New")).toEqual(["learning", 58]);
  });
});

describe("before confirming", () => {
  test("both halves are shown as they will be, and nothing is changed", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"]);
    const before = [await map.list(), await map.record("A")];
    const { kept, moved } = await map.splitPreview("A", [1]);
    expect(kept).toMatchObject({ status: "learning", parts: [{ text: "one", state: "passed" }] });
    expect(moved).toMatchObject({ status: "not_started", parts: [{ text: "two", state: "untouched" }] });
    expect([await map.list(), await map.record("A")]).toEqual(before);
    await map.split("A", [1], "New");
    for (const [name, half] of [["A", kept], ["New", moved]] as const) {
      const { status, estimate, parts } = await map.record(name);
      expect({ status, estimate, parts: parts.map(({ results: _, ...part }) => part) }).toEqual(half);
    }
  });

  test("only the owner can split, each half needs a Part, and the new one a name", async () => {
    const { app, map } = await start("A");
    const concept = map.idOf("A");
    const split = (moved: string[], name = "New") => app.learner.mutation(api.conceptEdits.split, { concept, moved, name });
    const stranger = app.t.withIdentity({ subject: "other" });
    await expect(stranger.mutation(api.conceptEdits.split, { concept, moved: ["A, two"], name: "New" })).rejects.toThrow("NO_CONCEPT");
    await expect(stranger.query(api.splitStep.preview, { concept, moved: ["A, two"] })).rejects.toThrow("NO_CONCEPT");
    await expect(app.t.mutation(api.conceptEdits.split, { concept, moved: ["A, two"], name: "New" })).rejects.toThrow("NOT_SIGNED_IN");
    await expect(app.t.query(api.splitStep.preview, { concept, moved: ["A, two"] })).rejects.toThrow("NOT_SIGNED_IN");
    await expect(split([])).rejects.toThrow("EMPTY_HALF");
    await expect(split(["A, one", "A, two"])).rejects.toThrow("EMPTY_HALF");
    await expect(split(["B, one"])).rejects.toThrow("NO_PART");
    await expect(split(["A, two"], "  ")).rejects.toThrow("A concept needs a name.");
    expect(await map.names()).toEqual(["Taught", "A"]);
  });
});

test("the halves are next to each other, with the same pages, and each sentence fits its Parts, also after an edit", async () => {
  const { app, map } = await start("A", "B");
  const [, whole] = await map.list();
  await map.split("A", [1], "New");
  expect(await map.names()).toEqual(["Taught", "A", "New", "B"]);
  const [, kept, moved] = await map.list();
  expect(kept).toMatchObject({ name: "A", chapter: whole!.chapter });
  expect(moved).toMatchObject({ name: "New", chapter: whole!.chapter });
  expect([kept!.can, moved!.can]).toEqual(["Can show an understanding of this: one.", "Can show an understanding of this: two."]);
  await app.learner.mutation(api.conceptEdits.addPart, { concept: map.idOf("New"), text: "three" });
  expect((await listed(map, "New")).can).toBe("Can show an understanding of each of these: two; three.");
  await seconds(1);
  await map.undo("New");
  await map.undo("A");
  expect((await map.list())[1]).toEqual(whole);
});

describe("the Learner's word", () => {
  test("goes with its Parts, and what they say of one half since leaves the other alone", async () => {
    const { app, map } = await start("A");
    await map.knows("A");
    const [date] = (await listed(map, "A")).reviewDates!;
    await map.split("A", [1], "New");
    for (const name of ["A", "New"]) {
      expect(await map.record(name)).toMatchObject({ status: "mastered", ownWord: true, corrections: [{ says: "i_know_this" }], parts: [{ onWord: true }] });
      expect((await listed(map, name)).reviewDates).toMatchObject([{ on: date!.on }]);
    }
    await app.learner.mutation(api.learnerModel.correct, { concept: map.idOf("New"), says: "i_dont_know_this" });
    await seconds(1);
    expect(await stands(map, "A")).toEqual(["mastered", 95]);
    expect(await stands(map, "New")).toEqual(["not_started", 20]);
    await map.undo("A");
    expect(await map.record("A")).toMatchObject({ status: "learning", estimate: 0.2, parts: [{ onWord: true }, { state: "untouched" }] });
    expect((await map.record("A")).corrections).toHaveLength(2);
  });
});

describe("links", () => {
  test("are both halves', also those that the Learner made or removed, and each can be changed by itself", async () => {
    const { map } = await start("A", "B", "C", "D", "E");
    await map.linked("A B", "C A", "A D");
    await map.add("A", "E");
    await map.unlink("A", "D");
    const before = await map.links();
    await map.split("A", [1], "New");
    expect(await map.links()).toEqual([...before, ...before.map((link) => link.replace("A", "New"))].toSorted());
    await map.unlink("New", "B");
    expect(await map.links()).toContain("A B");
    await map.undo("New");
    await map.undo("A");
    expect(await map.links()).toEqual(before);
  });

  test("past a deleted Concept are both halves' too", async () => {
    const { map } = await start("A", "B", "C");
    await map.linked("C B", "B A");
    await map.remove("B");
    await map.split("A", [1], "New");
    expect(await map.links()).toEqual(["C A", "C New"]);
    await map.bringBack("B");
    expect(await map.links()).toEqual(["B A", "B New", "C B"]);
  });

  test("of a neighbour that needs only one half since are the whole's after an undo", async () => {
    const { map } = await start("A", "B", "C");
    await map.linked("B A", "C A");
    await map.split("A", [1], "New");
    await map.unlink("B", "A");
    await map.unlink("C", "New");
    expect(await map.links()).toEqual(["B New", "C A"]);
    await map.undo("A");
    expect(await map.links()).toEqual(["B A", "C A"]);
  });

  test("that a neighbour's edit from before made or removed go and come back for both halves", async () => {
    const { map } = await start("A", "B", "C");
    await map.linked("C A");
    await map.add("B", "A");
    await map.unlink("C", "A");
    await map.split("A", [1], "New");
    expect(await map.links()).toEqual(["B A", "B New"]);
    await map.undo("B");
    expect(await map.links()).toEqual([]);
    await map.undo("C");
    expect(await map.links()).toEqual(["C A", "C New"]);
    await map.undo("A");
    expect(await map.links()).toEqual(["C A"]);
  });

  test("that were given to the new one since are the whole's after an undo", async () => {
    const { map } = await start("A", "B");
    await map.split("A", [1], "New");
    await map.add("B", "New");
    await map.undo("A");
    expect(await map.links()).toEqual(["B A"]);
  });
});

describe("a Thread", () => {
  test("with an open question follows its Part, and has the pages and the questions already", async () => {
    const { app, map } = await start("A");
    await asksAbout(app, map, "A", 1);
    await app.says("So.", reply("right", asks(2, "And two?")));
    await map.split("A", [1], "New");
    expect(await app.concept()).toMatchObject({ _id: map.idOf("New"), name: "New" });
    expect(await app.isAsking()).toBe(true);
    await app.says("So.", reply("right", asks(1, "Once more?")));
    expect(lastSent(app)).not.toContain("All about A.");
    expect(states(await map.record("New"))).toEqual([["two", "passed", 1]]);
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1]]);
    await map.undo("A");
    expect(await app.concept()).toMatchObject({ name: "A" });
    expect(await app.isAsking()).toBe(true);
  });

  test("stays with the half that kept the name if its question is there, or none is open", async () => {
    const { app, map } = await start("A");
    await asksAbout(app, map, "A", 1);
    const asking = app.thread;
    await answers(app, map, "A", [2, "right"]);
    await map.split("A", [1], "New");
    expect(await app.concept()).toMatchObject({ name: "A" });
    app.thread = asking;
    expect(await app.concept()).toMatchObject({ name: "A" });
    expect(await app.isAsking()).toBe(true);
  });

  test("on a half is told only of the questions on its own Parts", async () => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"], [2, "right"]);
    await map.split("A", [1], "New");
    await asksAbout(app, map, "New");
    expect(lastSent(app)).toContain("Question 2?");
    expect(lastSent(app)).not.toContain("What of A, 1?");
    expect(lastSent(app)).toContain("All about A.");
    await asksAbout(app, map, "A");
    expect(lastSent(app)).toContain("What of A, 1?");
    expect(lastSent(app)).not.toContain("Question 2?");
  });

  test("whose reply is being written during a split counts the answer for its Part, and follows what it asks", async () => {
    const { app, map } = await start("A");
    await asksAbout(app, map, "A", 1);
    app.willAnswer([judged("right"), "Right. ", 3000, "And two?", asks(2, "And two?")]);
    await app.send("So.");
    await seconds(1);
    await map.split("A", [1], "New");
    await app.replyEnds();
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1]]);
    expect(await app.concept()).toMatchObject({ name: "New" });
    expect(await app.isAsking()).toBe(true);
    await app.says("So.", reply("right"));
    expect(states(await map.record("New"))).toEqual([["two", "passed", 1]]);
  });

  test("whose reply is stopped before its first word after a split still follows its question", async () => {
    const { app, map } = await start("A");
    await asksAbout(app, map, "A", 2);
    app.willAnswer([3000, judged("right"), "Right."]);
    await app.send("So.");
    await seconds(1);
    await map.split("A", [1], "New");
    await app.learner.mutation(api.messages.stop, { thread: app.thread });
    await app.replyEnds();
    expect(await app.concept()).toMatchObject({ name: "New" });
    expect(await app.isAsking()).toBe(true);
  });

  test("whose reply is being written during an undo goes on with the whole", async () => {
    const { app, map } = await start("A");
    await map.split("A", [1], "New");
    await asksAbout(app, map, "New", 1);
    app.willAnswer([judged("right"), "Right. ", 3000, "Again?", asks(1, "Again?")]);
    await app.send("So.");
    await seconds(1);
    await map.undo("A");
    await app.replyEnds();
    expect(states(await map.record("A"))).toEqual([["one", "untouched", 0], ["two", "passed", 1]]);
    expect(await app.concept()).toMatchObject({ name: "A" });
    expect(await app.isAsking()).toBe(true);
  });

  test("in which the last message is edited after a split doesn't count that answer twice", async () => {
    const { app, map } = await start("A");
    await asksAbout(app, map, "A", 2);
    await app.says("No.", reply("wrong", asks(2, "Which?")));
    await map.split("A", [1], "New");
    const sent = (await app.read()).findLast(({ role }) => role === "learner")!;
    app.willAnswer(reply("right"));
    await app.learner.mutation(api.messages.edit, { message: sent._id, text: "Yes." });
    await app.replyEnds();
    const [part] = (await map.record("New")).parts;
    expect(part!.results.map(({ outcome, withdrawn }) => [outcome, withdrawn])).toEqual([["miss", true], ["not_counted", undefined]]);
  });
});

describe("a Review", () => {
  async function learnerInReview() {
    const { app, map } = await start("A", "B");
    for (const name of ["A", "B"]) {
      // The second Part is the first to be Due.
      await answers(app, map, name, [2, "right"]);
      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
      await answers(app, map, name, [1, "right"], [1, "right"]);
      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    }
    vi.setSystemTime(new Date("2027-05-01T12:00Z"));
    app.willAnswer(reply("other", asks(2, "What of two?")));
    app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
    await app.replyEnds();
    expect(await app.concept()).toMatchObject({ name: "A" });
    const place = async () => (await app.learner.query(api.threads.get, { thread: app.thread })).review;
    return { app, map, place };
  }

  test("follows the Part of its question, goes on, and goes back with an undo", async () => {
    const { app, map, place } = await learnerInReview();
    await map.split("A", [1], "New");
    expect(await app.concept()).toMatchObject({ name: "New" });
    expect(await place()).toEqual({ n: 1, of: 2, isDone: false });
    await map.undo("A");
    expect(await app.concept()).toMatchObject({ name: "A" });
    expect(await place()).toEqual({ n: 1, of: 2, isDone: false });
    await map.split("A", [1], "Newer");
    await app.says("So.", reply("right", asks(2, "What of B?")));
    expect(states(await map.record("Newer"))).toEqual([["two", "passed", 2]]);
    expect(await app.concept()).toMatchObject({ name: "B" });
    expect(await place()).toEqual({ n: 2, of: 2, isDone: false });
  });

  test("from before a split is counted once in the measures", async () => {
    const { app, map } = await learnerInReview();
    await app.says("So.", reply("right", asks(2, "What of B?")));
    const before = await app.learner.action(api.measures.get);
    expect(before.firstReviews).toMatchObject({ count: 1, of: 1 });
    await map.split("A", [1], "New");
    expect(await app.learner.action(api.measures.get)).toEqual(before);
    await map.undo("A");
    expect(await app.learner.action(api.measures.get)).toEqual(before);
  });

  test("asks a question that comes later on the half that has its Part", async () => {
    const { app, map } = await learnerInReview();
    await map.split("B", [1], "New");
    await app.says("So.", reply("right", asks(1, "What of B's?")));
    expect(await app.concept()).toMatchObject({ name: "New" });
    await app.says("So.", reply("right"));
    expect(states(await map.record("New"))).toEqual([["two", "passed", 2]]);
  });

  test("that is done stays with the half that kept the name, and can go on", async () => {
    const { app, map, place } = await learnerInReview();
    await app.says("So.", reply("right", asks(2, "What of B?")));
    await app.says("So.", reply("right"));
    await map.split("B", [1], "New");
    expect(await app.concept()).toMatchObject({ name: "B" });
    expect(await place()).toEqual({ n: 2, of: 2, isDone: true });
    app.willAnswer(reply("other", asks(1, "What next?")));
    await app.learner.mutation(api.reviews.goOn, { thread: app.thread, today: today() });
    await app.replyEnds();
    expect(await place()).toEqual({ n: 3, of: 4, isDone: false });
  });
});

describe("a split after a merge", () => {
  test.each([[true], [false]])("gives both the estimate of the merged one, mastered: %s, and undoing each brings back what there was", async (isMastered) => {
    const { app, map } = await start("A", "B");
    const all: [number, Kind][] = isMastered ? [[1, "right"], [2, "right"], [1, "right"]] : [[1, "right"], [2, "wrong"]];
    await answers(app, map, "A", ...all);
    await answers(app, map, "B", ...all);
    const both = async () => [await map.list(), await map.record("A"), await map.record("B")];
    const apart = await both();
    await map.merge("A", "B", { 0: 0 });
    const merged = [await map.list(), await map.record("A")];
    const [status, estimate] = await stands(map, "A");
    expect(status).toBe(isMastered ? "mastered" : "learning");

    // The Part that both had, and the other's own.
    await map.split("A", [0, 2], "New");
    for (const name of ["A", "New"]) expect(await stands(map, name)).toEqual([status, estimate]);
    const each = isMastered ? 2 : 1;
    expect(states(await map.record("New")).map(([text, , n]) => [text, n])).toEqual([["one", 2 * each], ["two", 1]]);
    expect(states(await map.record("A")).map(([text, , n]) => [text, n])).toEqual([["two", 1]]);
    await map.undo("A");
    expect([await map.list(), await map.record("A")]).toEqual(merged);
    await map.undo("A");
    expect(await both()).toEqual(apart);
  });

  test("gives an answer and the Learner's word since to the Concept that had the Part, once both are undone", async () => {
    const { app, map } = await start("A", "B");
    await map.merge("A", "B");
    await map.split("A", [2, 3], "New");
    await map.knows("New");
    await answers(app, map, "New", [2, "right"], [1, "wrong"]);
    await asksAbout(app, map, "New", 1);
    await map.undo("A");
    await map.undo("A");
    expect(states(await map.record("B"))).toEqual([["one", "shaky", 1], ["two", "passed", 1]]);
    expect((await map.record("B")).corrections).toHaveLength(1);
    expect(states(await map.record("A"))).toEqual([["one", "untouched", 0], ["two", "untouched", 0]]);
    expect(await app.concept()).toMatchObject({ name: "B" });
    expect(await app.isAsking()).toBe(true);
  });
});

describe("a half", () => {
  test("can be split and merged again, and all of it undone", async () => {
    const { app, map } = await start("A", "B");
    await app.learner.mutation(api.conceptEdits.addPart, { concept: map.idOf("A"), text: "three" });
    await seconds(1);
    await answers(app, map, "A", [1, "right"], [2, "right"], [3, "right"]);
    const before = [await map.list(), await map.record("A")];
    await map.split("A", [1, 2], "Half");
    await map.split("Half", [1], "Quarter");
    for (const name of ["A", "Half", "Quarter"]) expect(await stands(map, name)).toEqual(["mastered", 97]);
    await answers(app, map, "Quarter", [1, "wrong"]);
    expect((await listed(map, "Half")).status).toBe("mastered");
    await map.merge("B", "Quarter", { 0: 0 });
    expect(states(await map.record("B"))).toEqual([["one", "shaky", 2], ["two", "untouched", 0]]);
    await answers(app, map, "B", [1, "right"]);
    await expect(map.undo("Half")).rejects.toThrow("“Quarter” has been merged into “B”. Undo that first.");
    await map.undo("B");
    // The answer went to the Part that was kept.
    expect(states(await map.record("Quarter"))).toEqual([["three", "shaky", 2]]);
    await expect(map.undo("A")).rejects.toThrow("“Half” has been edited since. Undo that first.");
    await map.undo("Half");
    await map.undo("A");
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1], ["two", "passed", 1], ["three", "shaky", 2]]);
    expect(await map.names()).toEqual(["Taught", "A", "B"]);
    expect((await map.list())[1]!.can).toBe((before[0] as Awaited<ReturnType<Map["list"]>>)[1]!.can);
  });

  test.each([["A", "New"], ["New", "A"]])("merged with the other counts each answer once: %s", async (into, other) => {
    const { app, map } = await start("A");
    await answers(app, map, "A", [1, "right"], [2, "right"]);
    const before = await stands(map, "A");
    await map.split("A", [1], "New");
    await map.merge(into, other);
    expect(await stands(map, into)).toEqual(before);
    await answers(app, map, into, [1, "right"]);
    expect(await stands(map, into)).toEqual(["mastered", 97]);
    await map.split(into, [1], "Newer");
    for (const name of [into, "Newer"]) expect(await stands(map, name)).toEqual(["mastered", 97]);
    await answers(app, map, "Newer", [1, "wrong"]);
    expect((await listed(map, into)).status).toBe("mastered");
    await map.undo(into);
    await map.undo(into);
    await map.undo("A");
    expect((await map.record("A")).parts.flatMap(({ results }) => results)).toHaveLength(4);
    expect(await map.names()).toEqual(["Taught", "A"]);
  });

  test("that was never asked about is still not started once it is merged into another like it", async () => {
    const { app, map } = await start("A", "B");
    await answers(app, map, "A", [1, "right"]);
    await map.split("A", [1], "New");
    await map.merge("B", "New");
    expect(await stands(map, "B")).toEqual(["not_started", 58]);
  });

  test("that is deleted has to be brought back before the split is undone", async () => {
    const { map } = await start("A");
    await map.split("A", [1], "New");
    await map.remove("New");
    await expect(map.undo("A")).rejects.toThrow("you have deleted “New”. Bring it back first.");
    await map.bringBack("New");
    await map.undo("A");
    expect(await map.names()).toEqual(["Taught", "A"]);
    expect(await map.deleted()).toEqual([]);
  });
});
