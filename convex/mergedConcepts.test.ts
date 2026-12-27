// Merging two Concepts, and undoing it: what the Learner sees before and after, and what the Threads,
// Reviews and links do. The rules for the answers have direct tests in merges.test.ts, and what a
// Chapter does that teaches a merged one is in concepts.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { withConcepts } from "../tests/conceptMap";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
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

/** Goes to a new Thread on a Concept, where its first Part is asked about. */
async function asksAbout(app: App, map: Map, name: string, part = 1) {
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: map.idOf(name) });
  await app.says("Go on.", reply("other", asks(part, `What of ${name}?`)));
}

describe("before confirming", () => {
  test("the Parts, status and estimate are shown for these pairs, and nothing is changed", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await asksAbout(app, map, "A");
    await app.says("So.", reply("right"));
    await map.knows("B");
    const before = [await map.list(), await map.record("A"), await map.record("B")];

    const apart = await map.preview("A", "B");
    expect(apart.status).toBe("learning");
    expect(apart.parts.map(({ text, state, onWord }) => [text, state, onWord])).toEqual([
      ["one", "passed", false], ["two", "untouched", false], ["one", "passed", true], ["two", "passed", true],
    ]);
    const paired = await map.preview("A", "B", { 0: 0, 1: 1 });
    expect(paired).toMatchObject({ status: "mastered", estimate: 0.95, parts: [{ onWord: true }, { onWord: true }] });
    expect([await map.list(), await map.record("A"), await map.record("B")]).toEqual(before);

    await map.merge("A", "B", { 0: 0, 1: 1 });
    const { status, estimate, parts } = await map.record("A");
    expect({ status, estimate, parts: parts.map(({ results: _, ...part }) => part) }).toEqual(paired);
  });

  test("a model suggests which Parts are the same, and what makes no sense is left out", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    const suggest = () => app.learner.action(api.mergeStep.suggest, { concept: map.idOf("A"), other: map.idOf("B") });
    const answer = [
      { second: "b2", first: "a1" }, { second: "b2", first: "a2" }, { second: "b1", first: "a1" }, { second: "b9", first: "a2" }, "b1",
    ];
    app.willAnswer([JSON.stringify({ pairs: answer })]);
    expect(await suggest()).toEqual({ pairs: [{ part: "B, two", same: "A, one" }] });
    app.willAnswer(['{"pairs": []}']);
    expect(await suggest()).toEqual({ pairs: [] });
    app.willAnswer(["I can't."]);
    expect(await suggest()).toMatchObject({ problem: { message: "The model's answer made no sense." } });
  });

  test("the Learner is told if no model can answer, and can merge without", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    app.willAnswer([{ message: "Your Claude allowance is used up." }]);
    const suggested = await app.learner.action(api.mergeStep.suggest, { concept: map.idOf("A"), other: map.idOf("B") });
    expect(suggested).toEqual({ problem: { message: "Your Claude allowance is used up." } });
    await map.merge("A", "B", { 0: 1 });
    expect((await map.record("A")).parts).toHaveLength(3);
  });

  test("only the owner can merge, and only two different Concepts with their own Parts", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    const [concept, other] = [map.idOf("A"), map.idOf("B")];
    const merge = (args: { other?: typeof other; pairs?: { part: string; same: string }[] }) =>
      app.learner.mutation(api.conceptEdits.merge, { concept, other, pairs: [], ...args });
    const stranger = app.t.withIdentity({ subject: "other" });
    await expect(stranger.mutation(api.conceptEdits.merge, { concept, other, pairs: [] })).rejects.toThrow("NO_CONCEPT");
    await expect(stranger.query(api.mergeStep.preview, { concept, other, pairs: [] })).rejects.toThrow("NO_CONCEPT");
    await expect(app.t.action(api.mergeStep.suggest, { concept, other })).rejects.toThrow("NOT_SIGNED_IN");
    await expect(merge({ other: concept })).rejects.toThrow("SAME_CONCEPT");
    await expect(merge({ pairs: [{ part: "A, one", same: "A, one" }] })).rejects.toThrow("NO_PART");
    await expect(merge({ pairs: ["one", "two"].map((same) => ({ part: "B, one", same: `A, ${same}` })) })).rejects.toThrow("PAIRED_TWICE");
    await map.remove("B");
    await expect(merge({})).rejects.toThrow("CONCEPT_DELETED");
    expect(await map.names()).toEqual(["Taught", "A"]);
  });
});

test("the merged Concept has the answers, corrections, pages and Parts of both, and the other is gone from everywhere", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", "B");
  await asksAbout(app, map, "A");
  await app.says("So.", reply("right"));
  await asksAbout(app, map, "B");
  await app.says("No.", reply("wrong"));
  const chapters = (await map.list()).map(({ chapter }) => chapter);
  await map.merge("A", "B", { 0: 0 });

  expect(await map.names()).toEqual(["Taught", "A"]);
  expect(await map.deleted()).toEqual([]);
  expect((await map.list())[1]).toMatchObject({ name: "A", chapter: chapters[1], alsoIn: [chapters[2]] });
  expect(states(await map.record("A"))).toEqual([["one", "shaky", 2], ["two", "untouched", 0], ["two", "untouched", 0]]);
  expect((await app.learner.action(api.projects.contents, { project: app.project })).concepts).toBe(2);
  // The line of an old answer leads to the Concept that it counts for now.
  expect((await app.read()).findLast(({ result }) => result)!.result).toMatchObject({ concept: map.idOf("A"), part: "one", outcome: "miss" });
  await expect(app.learner.mutation(api.conceptEdits.rename, { concept: map.idOf("B"), name: "C" })).rejects.toThrow(/CONCEPT_MERGED.*“A”/);
});

test("a result from before a merge that is withdrawn counts for nothing on the merged Concept", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", "B");
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: map.idOf("B") });
  await app.says("Go on.", reply("other", asks(1, "What of B?")));
  await app.says("No.", reply("wrong", asks(1, "And here?")));
  await map.merge("A", "B", { 0: 0 });
  expect(await map.record("A")).toMatchObject({ status: "learning" });
  await app.says("I was right.", [judged("pushback", { misjudged: true }), "You were."]);
  expect(await map.record("A")).toMatchObject({ estimate: 0.2, parts: [{ state: "untouched", results: [{ withdrawn: true }] }, {}, {}] });
});

test("the Learner's word on each stays the word on its Parts", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B");
  await map.knows("A");
  await seconds(1);
  await map.knows("B");
  await map.merge("A", "B");
  expect((await map.record("A")).parts.map(({ onWord }) => onWord)).toEqual([true, true, true, true]);
});

describe("links", () => {
  test("of both are the merged Concept's, each once, and come back as they were", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D", "E");
    await map.linked("A C", "B C", "B D", "E B", "A B");
    const before = await map.links();
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A C", "A D", "E A"]);
    expect(await map.dropped("A")).toEqual([]);
    await map.undo("A");
    expect(await map.links()).toEqual(before);
  });

  test("the app drops its own newest one that closes a loop, says which, and has it back after an undo", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C");
    await map.linked("A C", "C B");
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A C"]);
    expect(await map.dropped("A")).toEqual(["C A, app's"]);
    await map.undo("A");
    expect(await map.links()).toEqual(["A C", "C B"]);
  });

  test("if they are all the Learner's, the merge isn't saved, and the loop is shown", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C");
    await map.add("A", "C");
    await map.add("C", "B");
    await expect(map.merge("A", "B")).rejects.toThrow("Not merged, because your own links would go round in a circle: “C” needs “A”, which needs “C”.");
    expect(await map.names()).toEqual(["Taught", "A", "B", "C"]);
    expect(await map.links()).toEqual(["A C", "C B"]);
  });

  test("one that the Learner removed stays away, unless they added the other's themselves", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D");
    await map.linked("A C", "B C", "A D");
    await map.add("B", "D");
    await map.unlink("A", "C");
    await map.unlink("A", "D");
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A D"]);
    // Both had it, and it goes and comes back as one.
    await map.undo("A");
    await map.undo("A");
    await map.unlink("B", "D");
    await map.undo("B");
    await map.add("A", "C");
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A C", "A D"]);
  });

  test("one that both had from the Learner is removed as one, and brought back as one", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C");
    await map.add("A", "C");
    await map.add("B", "C");
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A C"]);
    await map.unlink("A", "C");
    expect(await map.links()).toEqual([]);
    await map.undo("A");
    expect(await map.links()).toEqual(["A C"]);
    await map.undo("A");
    expect(await map.links()).toEqual(["A C", "B C"]);
  });

  test("past a deleted Concept are the merged one's, and go back with it", async () => {
    const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D");
    await map.linked("B C", "C D");
    await map.remove("C");
    await map.merge("A", "B");
    expect(await map.links()).toEqual(["A D"]);
    await map.undo("A");
    expect(await map.links()).toEqual(["B D"]);
    await map.bringBack("C");
    expect(await map.links()).toEqual(["B C", "C D"]);
  });
});

describe("a Thread", () => {
  test.each<[string, Record<number, number>, string[]]>([
    ["is paired", { 0: 1 }, ["one", "untouched", "two", "passed", "two", "untouched"]],
    ["is kept", {}, ["one", "untouched", "two", "untouched", "one", "passed", "two", "untouched"]],
  ])("on the other goes on with the merged one, and its open question keeps its Part if that %s", async (_, pairs, expected) => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await asksAbout(app, map, "B");
    await map.merge("A", "B", pairs);
    expect(await app.concept()).toMatchObject({ _id: map.idOf("A"), name: "A" });
    expect(await app.isAsking()).toBe(true);
    await app.says("So.", reply("right", asks(1, "And why?")));
    expect((await app.concept()).parts.flatMap(({ text, state }) => [text, state])).toEqual(expected);
    expect(await app.outcomes()).toContainEqual(["right", "pass"]);
  });

  test("on either has the questions asked on both, and the pages again, once", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await asksAbout(app, map, "B");
    await app.says("So.", reply("right"));
    await asksAbout(app, map, "A");
    await map.merge("A", "B", { 0: 0 });
    await app.says("So.", reply("right", asks(2, "And why?")));
    expect(lastSent(app)).toContain("What of B? (answered rightly)");
    expect(lastSent(app)).toContain("All about B.");
    await app.says("Because.", reply("right"));
    expect(lastSent(app)).not.toContain("All about B.");
  });

  test("whose reply is being written during a merge counts its answer for both, and keeps what it asks", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await asksAbout(app, map, "B");
    app.willAnswer([judged("right"), "Right. ", 3000, "And two?", asks(2, "And two?")]);
    await app.send("So.");
    await seconds(1);
    await map.merge("A", "B", { 0: 0 });
    await app.replyEnds();
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1], ["two", "untouched", 0], ["two", "untouched", 0]]);
    expect(await app.isAsking()).toBe(true);
    await app.says("So.", reply("right"));
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1], ["two", "untouched", 0], ["two", "passed", 1]]);
  });

  test("goes on to the next Concept as before, although it got the pages again", async () => {
    const app = await learnerInThread({ lead: "tutor" });
    const map = await withConcepts(app, "A", "B", "C");
    await asksAbout(app, map, "A");
    await app.learner.mutation(api.threads.setLead, { thread: app.thread, lead: "tutor" });
    await app.says("So.", reply("right", asks(2, "Two?")));
    await app.says("So.", reply("right", asks(1, "Again?")));
    await map.merge("A", "B", { 0: 0, 1: 1 });
    await app.says("So.", reply("right", asks(1, "What next?")));
    expect(await map.record("A")).toMatchObject({ status: "mastered" });
    expect((await app.concept())._id).not.toBe(map.idOf("A"));
  });

  test("in which the last message is edited after a merge doesn't count that answer twice", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await asksAbout(app, map, "B");
    await app.says("No.", reply("wrong", asks(1, "Which?")));
    await map.merge("A", "B", { 0: 0 });
    const sent = (await app.read()).findLast(({ role }) => role === "learner")!;
    app.willAnswer(reply("right"));
    await app.learner.mutation(api.messages.edit, { message: sent._id, text: "Yes." });
    await app.replyEnds();
    const [part] = (await map.record("A")).parts;
    expect(part!.results.map(({ outcome, withdrawn }) => [outcome, withdrawn])).toEqual([["miss", true], ["not_counted", undefined]]);
  });
});

describe("a Review", () => {
  /** A Learner in a Review of A, B and C, with the question on A open. */
  async function learnerInReview() {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B", "C");
    for (const name of ["A", "B", "C"]) {
      await map.knows(name);
      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    }
    vi.setSystemTime(new Date("2027-05-01T12:00Z"));
    app.willAnswer(reply("other", asks(1, "What of A?")));
    app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
    await app.replyEnds();
    const place = async () => (await app.learner.query(api.threads.get, { thread: app.thread })).review;
    return { app, map, place };
  }

  test("asks one question on two that were merged, and goes on with the others", async () => {
    const { app, map, place } = await learnerInReview();
    await map.merge("A", "B");
    expect(await place()).toEqual({ n: 1, of: 2, isDone: false });
    await app.says("So.", reply("right", asks(1, "What of C?")));
    expect(await app.concept()).toMatchObject({ name: "C" });
    await app.says("So.", reply("right"));
    expect(await place()).toEqual({ n: 2, of: 2, isDone: true });
  });

  test("on the one that was merged keeps its question and its place", async () => {
    const { app, map, place } = await learnerInReview();
    await app.says("So.", reply("right", asks(1, "What of B?")));
    await map.merge("C", "B");
    expect(await place()).toEqual({ n: 2, of: 2, isDone: false });
    expect(await app.concept()).toMatchObject({ name: "C" });
    await app.says("So.", reply("right"));
    expect(await place()).toMatchObject({ isDone: true });
    expect((await map.record("C")).parts.map(({ results }) => results.length)).toEqual([0, 0, 1, 0]);
  });

  test("has a question back that a merge left out, also if the Learner wrote meanwhile", async () => {
    const { app, map, place } = await learnerInReview();
    await map.merge("A", "B");
    await app.says("Hm.", reply("other"));
    expect(await place()).toMatchObject({ n: 1, of: 2 });
    await map.undo("A");
    expect(await place()).toMatchObject({ n: 1, of: 3 });
    await app.says("So.", reply("right", asks(1, "What of C?")));
    await app.says("So.", reply("right", asks(1, "What of B?")));
    expect(await app.concept()).toMatchObject({ name: "B" });
    await app.says("So.", reply("right"));
    expect(await place()).toEqual({ n: 3, of: 3, isDone: true });
  });

  test("goes on where it was after an undo", async () => {
    const { app, map, place } = await learnerInReview();
    await map.merge("A", "B");
    await map.undo("A");
    expect(await place()).toEqual({ n: 1, of: 3, isDone: false });
    await app.says("So.", reply("right", asks(1, "What of B?")));
    expect(await app.concept()).toMatchObject({ name: "B" });
  });
});

describe("undoing a merge", () => {
  test("brings both back as they were", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await map.linked("A Taught", "B A");
    await asksAbout(app, map, "A");
    await app.says("So.", reply("right"));
    await map.knows("B");
    await app.learner.mutation(api.conceptEdits.rename, { concept: map.idOf("B"), name: "Bee" });
    await seconds(1);
    const all = async () => [await map.list(), await map.record("A"), await map.record("B")];
    const before = await all();
    await map.merge("A", "B", { 0: 0 });
    // What was edited on it before can't be undone while it is part of another.
    expect((await map.record("A")).lastEdit!.change).toMatchObject({ does: "merge", name: "Bee" });
    await map.undo("A");
    expect(await all()).toEqual(before);
    await map.undo("B");
    expect((await map.list()).map(({ name }) => name)).toContain("B");
  });

  test("gives an answer since then to the Concept that has its Part, and of a pair to the one that was kept", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await map.merge("A", "B", { 0: 0 });
    await asksAbout(app, map, "A", 1);
    await app.says("So.", reply("right", asks(3, "And that?")));
    await app.says("So.", reply("wrong", asks(3, "Which?")));
    await map.undo("A");
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1], ["two", "untouched", 0]]);
    expect(states(await map.record("B"))).toEqual([["one", "untouched", 0], ["two", "shaky", 1]]);
    // The question that is open goes with its Part.
    expect(await app.concept()).toMatchObject({ name: "B" });
    expect(await app.isAsking()).toBe(true);
    // Merged again, all of it is there.
    await map.merge("A", "B", { 0: 0 });
    expect(states(await map.record("A"))).toEqual([["one", "passed", 1], ["two", "untouched", 0], ["two", "shaky", 1]]);
  });

  test("gives each what the Learner said of its Parts", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await map.merge("A", "B");
    await map.knows("A");
    await map.undo("A");
    expect((await map.list()).map(({ status }) => status)).toEqual(["not_started", "mastered", "mastered"]);
    await map.merge("A", "B");
    expect((await map.record("A")).corrections).toHaveLength(1);
  });

  test("while a reply is written gives the answer to the Concept that has its Part", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await map.merge("A", "B");
    await asksAbout(app, map, "A", 3);
    app.willAnswer([judged("right"), "Right. ", 3000, "Go on."]);
    await app.send("So.");
    await seconds(1);
    await map.undo("A");
    await app.replyEnds();
    expect(states(await map.record("A"))).toEqual([["one", "untouched", 0], ["two", "untouched", 0]]);
    expect(states(await map.record("B"))).toEqual([["one", "passed", 1], ["two", "untouched", 0]]);
  });

  test.each([
    ["A", 1, 3, "A", ["B", "passed"]],
    ["B", 3, 1, "B", ["A", "passed"]],
  ])("while a reply is written that goes on to a Part of %s, has the next answer go there", async (name, next, open, owner, [first]) => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    await map.merge("A", "B");
    await asksAbout(app, map, "A", open);
    app.willAnswer([judged("right"), "Right. ", 3000, "And this?", asks(next, "And this?")]);
    await app.send("So.");
    await seconds(1);
    await map.undo("A");
    await app.replyEnds();
    expect(states(await map.record(first!))[0]).toEqual(["one", "passed", 1]);
    expect(states(await map.record(owner))[0]).toEqual(["one", "untouched", 0]);
    expect(await app.concept()).toMatchObject({ name });
    expect(await app.isAsking()).toBe(true);
    await app.says("So.", reply("right"));
    for (const one of ["A", "B"]) expect(states(await map.record(one))).toEqual([["one", "passed", 1], ["two", "untouched", 0]]);
  });

  test("comes after undoing what was edited since", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B");
    const before = await map.list();
    await map.merge("A", "B");
    await app.learner.mutation(api.conceptEdits.removePart, { concept: map.idOf("A"), part: "B, one" });
    await seconds(1);
    await map.undo("A");
    await map.undo("A");
    expect(await map.list()).toEqual(before);
  });

  test("works for several merges, one after the other", async () => {
    const app = await learnerInThread();
    const map = await withConcepts(app, "A", "B", "C");
    await asksAbout(app, map, "C");
    await app.says("So.", reply("right"));
    const listed = async () => (await map.list()).map(({ name, parts, status, reviewDates = [] }) => ({ name, parts, status, reviewDates }));
    const before = await listed();
    await map.merge("B", "C", { 0: 0 });
    await map.merge("A", "B", { 0: 1 });
    expect(await map.names()).toEqual(["Taught", "A"]);
    expect(states(await map.record("A"))).toEqual([["one", "untouched", 0], ["two", "passed", 1], ["two", "untouched", 0], ["two", "untouched", 0]]);
    await map.undo("A");
    expect(await map.names()).toEqual(["Taught", "A", "B"]);
    expect(states(await map.record("B"))[0]).toEqual(["one", "passed", 1]);
    await map.undo("B");
    expect(await listed()).toEqual(before);
  });
});

test("a merged Concept that is deleted comes back with all it had, and can still be taken apart", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B");
  const before = await map.list();
  await map.merge("A", "B");
  const merged = await map.list();
  await map.remove("A");
  expect(await map.names()).toEqual(["Taught"]);
  expect(await map.deleted()).toEqual(["A"]);
  await map.bringBack("A");
  expect(await map.list()).toEqual(merged);
  await map.undo("A");
  expect(await map.list()).toEqual(before);
});

test("the question asked in a Thread on it is still the first one's after a merge into it", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  await map.merge("Taught", "A");
  await app.says("Yes.", reply("right"));
  expect(states(await map.record("Taught"))[0]).toEqual(["what it says", "passed", 1]);
});
