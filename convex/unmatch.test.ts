// "Not the same" on a Concept that the Learner has worked on: its answers, the tutor, and Undo. What Chapters
// do with it is in concepts.test.ts.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withConcepts } from "../tests/conceptMap";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

/** A Concept A that a later Chapter was matched to, and others that the app has found. */
async function start(...others: string[]) {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", ...others);
  await app.addPages([{ n: 300, printed: "300", text: "All about the other A." }]);
  const chapter = await app.t.run(async (ctx) => {
    const owned = { owner: "learner", source: app.source };
    const about = { n: 9, title: "Later", kind: "chapter" as const, firstPage: 300, lastPage: 300, first: "300", last: "300" };
    const chapter = await ctx.db.insert("chapters", { ...owned, ...about, conceptsFound: true });
    const { quotes } = (await ctx.db.get(map.idOf("A")))!;
    const quote = { source: app.source, chapter, page: 300, words: "about the other A", pages: [300] };
    await ctx.db.patch(map.idOf("A"), { quotes: [...quotes, quote] });
    return chapter;
  });
  return {
    app,
    map,
    chapter,
    async notTheSame(name = "A") {
      app.willAnswer([JSON.stringify({ name: "Other A", shows: "Can explain the other A.", parts: ["three", "four"] })]);
      const made = await app.learner.action(api.unmatchStep.notTheSame, { concept: map.idOf(name), chapter });
      await seconds(1);
      return (made as Extract<typeof made, { concept: unknown }>).concept;
    },
    async worksOn(concept: ReturnType<typeof map.idOf>) {
      app.thread = await app.learner.mutation(api.threads.workOn, { concept });
      await app.says("Go on.", reply("other", asks(1, "What is it?")));
    },
    /** Takes back the latest edit of a Concept that has no name in the map. */
    async undoOn(concept: ReturnType<typeof map.idOf>) {
      const { lastEdit } = await app.learner.query(api.learnerModel.get, { concept });
      await app.learner.mutation(api.conceptEdits.undo, { concept, edit: lastEdit!._id });
      await seconds(1);
    },
    /** The Chapters with "Not the same" beside them. */
    async matchesOf(concept: ReturnType<typeof map.idOf>) {
      const chapters = await app.learner.query(api.unmatchStep.chapters, { concept });
      return chapters.filter(({ isMatch }) => isMatch).map(({ _id }) => _id);
    },
    lastSent: () => app.requests.at(-1)!.messages.at(-1)!.text,
  };
}

test("the answers stay with the old Concept, and the tutor has the right pages of both from the next message", async () => {
  const { app, map, notTheSame, worksOn, lastSent } = await start();
  await worksOn(map.idOf("A"));
  expect(lastSent()).toContain("All about the other A.");
  await app.says("So.", reply("right", asks(2, "And why?")));
  const { parts, status, estimate } = await map.record("A");

  const made = await notTheSame();
  expect(await map.record("A")).toMatchObject({ parts, status, estimate });
  expect(await app.learner.query(api.learnerModel.get, { concept: made })).toMatchObject({ status: "not_started", estimate: 0.2 });
  // The Thread stays where it is, with its question.
  expect(await app.isAsking()).toBe(true);
  await app.says("Because.", reply("right"));
  expect(lastSent()).toContain("All about A.");
  expect(lastSent()).not.toContain("All about the other A.");
  expect(lastSent()).toContain("Other A");
  await app.says("Go on.", reply("other"));
  expect(lastSent()).not.toContain("All about A.");

  await worksOn(made);
  expect(lastSent()).toContain("All about the other A.");
  expect(lastSent()).not.toContain("All about A.");
});

test("it can't be undone once the new Concept was answered, and the two can be merged instead", async () => {
  const { app, map, chapter, notTheSame, worksOn } = await start();
  const made = await notTheSame();
  await worksOn(made);
  await app.says("So.", reply("right"));
  await expect(map.undo("A")).rejects.toMatchObject({ data: { code: "ANSWERED", message: expect.stringContaining("Merge it into “A” instead") } });

  await app.learner.mutation(api.conceptEdits.merge, { concept: map.idOf("A"), other: made, pairs: [] });
  await seconds(1);
  expect((await map.record("A")).parts.map(({ text, results }) => [text, results.length])).toEqual([["one", 0], ["two", 0], ["three", 1], ["four", 0]]);
  // The Learner put them together, so it is that merge that can be undone.
  const chapters = await app.learner.query(api.unmatchStep.chapters, { concept: map.idOf("A") });
  expect(chapters.map(({ _id, isMatch }) => [_id === chapter, isMatch])).toEqual([[false, false], [true, false]]);
  await map.undo("A");
  expect((await map.list()).map(({ name }) => name)).toContain("Other A");
});

test("it can't be undone while an answer on the new Concept is being judged", async () => {
  const { app, map, notTheSame, worksOn } = await start();
  const made = await notTheSame();
  await worksOn(made);
  const answered = app.says("So.", [2000, ...reply("right")]);
  await expect(map.undo("A")).rejects.toMatchObject({ data: { code: "STILL_WRITING" } });
  await answered;
  await seconds(5);
  await expect(map.undo("A")).rejects.toMatchObject({ data: { code: "ANSWERED" } });
});

test("a match that is back after its version was split and put together again can be undone again", async () => {
  const { app, map, chapter, notTheSame, undoOn, matchesOf } = await start();
  const made = await notTheSame();
  const [part] = (await map.list()).find(({ _id }) => _id === made)!.parts;
  await app.learner.mutation(api.conceptEdits.split, { concept: made, moved: [part!.id], name: "Half" });
  await seconds(1);
  await undoOn(made);
  await map.undo("A");
  expect(await matchesOf(map.idOf("A"))).toEqual([chapter]);
  await notTheSame();
  expect(await matchesOf(map.idOf("A"))).toEqual([]);
});

test("a half of a merged Concept has a match only where the whole has one", async () => {
  const { app, map, chapter, matchesOf } = await start("B", "X");
  // B was found in the later Chapter, and A was matched to it.
  await app.t.run(async (ctx) => {
    const { quotes: [quote] } = (await ctx.db.get(map.idOf("B")))!;
    await ctx.db.patch(map.idOf("B"), { quotes: [{ ...quote!, chapter }] });
  });
  await map.merge("X", "B");
  await map.split("X", [2, 3], "Half of X");
  expect(await matchesOf(map.idOf("X"))).toEqual([]);
  expect(await matchesOf(map.idOf("Half of X"))).toEqual([]);
  await map.split("A", [1], "Half of A");
  expect(await matchesOf(map.idOf("Half of A"))).toEqual([chapter]);
});

test("it can't be undone before an edit of the new Concept is, and a Thread on that goes back to the old one", async () => {
  const { app, map, notTheSame, worksOn, undoOn } = await start();
  const made = await notTheSame();
  await worksOn(made);
  await app.learner.mutation(api.conceptEdits.rename, { concept: made, name: "Something else" });
  await seconds(1);
  await expect(map.undo("A")).rejects.toMatchObject({ data: { code: "HALF_CHANGED" } });
  await undoOn(made);
  await map.undo("A");
  expect((await app.concept()).name).toBe("A");
  expect(await app.isAsking()).toBe(false);
  await app.says("Go on.", reply("other", asks(1, "What is A?")));
  await app.says("So.", reply("right"));
  expect((await map.record("A")).parts[0]).toMatchObject({ text: "one", state: "passed" });
});

test("links that the Learner made or removed stay with the old Concept, and an undo puts the others back", async () => {
  const { app, map, chapter, notTheSame } = await start("B", "C", "D");
  // C and D were found in the Chapter that was matched, before the app kept which Chapter a link came with.
  await app.t.run(async (ctx) => {
    for (const name of ["C", "D"]) {
      const { quotes: [quote] } = (await ctx.db.get(map.idOf(name)))!;
      await ctx.db.patch(map.idOf(name), { quotes: [{ ...quote!, chapter }] });
    }
  });
  await map.linked("A B", "C A", "D A");
  await map.unlink("D", "A");
  await map.add("D", "C");
  const before = await map.links();
  expect(before).toEqual(["A B", "C A", "D C"]);
  const made = await notTheSame();
  const needs = async (id: typeof made) => (await map.list()).find(({ _id }) => _id === id)!.needs;
  expect(await needs(map.idOf("C"))).toEqual([made]);
  expect(await needs(map.idOf("A"))).toEqual([map.idOf("B")]);
  expect(await needs(map.idOf("D"))).toEqual([map.idOf("C")]);
  await map.undo("A");
  expect(await map.links()).toEqual(before);
});

test("a link that would close a loop is left out", async () => {
  const { app, map, chapter, notTheSame } = await start("C");
  await app.t.run(async (ctx) => {
    const { quotes: [quote] } = (await ctx.db.get(map.idOf("C")))!;
    await ctx.db.patch(map.idOf("C"), { quotes: [{ ...quote!, chapter }] });
  });
  await map.linked("A C", "C A");
  const made = await notTheSame();
  const needs = (await map.list()).map(({ _id, needs }) => [_id, needs]);
  expect(needs).toContainEqual([made, [map.idOf("C")]]);
  expect(needs).toContainEqual([map.idOf("C"), []]);
});

test("after a merge, only what was matched can be undone, and then the merge", async () => {
  const { map, app, chapter, notTheSame } = await start("B");
  await map.merge("B", "A");
  const merged = await map.list();
  const chapters = await app.learner.query(api.unmatchStep.chapters, { concept: map.idOf("B") });
  expect(chapters.filter(({ isMatch }) => isMatch).map(({ _id }) => _id)).toEqual([chapter]);
  await notTheSame("B");
  await map.undo("B");
  expect(await map.list()).toEqual(merged);
  await map.undo("B");
  expect((await map.list()).find(({ _id }) => _id === map.idOf("A"))!.alsoIn).toEqual([chapter]);
});

test("another owner can neither see a Concept's Chapters nor undo a match", async () => {
  const { app, map, chapter } = await start();
  const other = app.t.withIdentity({ subject: "other" });
  const refused = { data: { code: "NO_CONCEPT" } };
  await expect(other.query(api.unmatchStep.chapters, { concept: map.idOf("A") })).rejects.toMatchObject(refused);
  await expect(other.action(api.unmatchStep.notTheSame, { concept: map.idOf("A"), chapter })).rejects.toMatchObject(refused);
  await expect(app.t.query(api.unmatchStep.chapters, { concept: map.idOf("A") })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
});
