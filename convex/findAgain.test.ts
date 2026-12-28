// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { again, concept, definition, editorOf, finds, group, ideal, learnerApp, must, noting, partsFor, version, wordsOn } from "../tests/chapterBook";
import { asks, finds as looksUp, judged } from "../tests/fakeModel";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** So much text on the pages of Rings that they take two stretches. */
const LONG = { 5: 80_000, 6: 80_000, 7: 80_000, 8: 80_000 };

/** The Chapter on Rings with these Concepts, one on each page from the fifth, and what the Learner does with it. */
async function withRings(...names: string[]) {
  const app = learnerApp();
  const added = await app.withBook();
  const { project, source, rings } = added;
  app.answerWith(finds(names.map((name, i) => concept(`c${i + 1}`, name, 5 + i))), partsFor(names.length));
  const thread = await app.start(rings);
  await app.reaches(thread, "found");
  const ids = Object.fromEntries((await app.concepts(project)).map(({ name, _id }) => [name, _id]));
  const chapter = async (id: Id<"chapters"> = rings) =>
    (await app.learner.query(api.chapters.list, { source })).chapters.find(({ _id }) => _id === id)!;
  return {
    ...added,
    app,
    thread,
    idOf: (name: string) => ids[name]!,
    names: async () => (await app.concepts(project)).map(({ name }) => name),
    counts: () => app.learner.query(api.findAgain.counts, { chapter: rings }),
    ask: () => app.learner.mutation(api.findAgain.start, { chapter: rings }),
    chapter,
    /** Goes on until looking again has got this far, and says how it stands. */
    reaches: async (state: string) => (await app.until(chapter, ({ again }) => again?.state === state)).again!,
  };
}

test("a Chapter's Concepts are found again: a match gets the new pages, a new one is added, and an untouched one that isn't found goes", async () => {
  const { app, project, rings, names, ask, reaches, chapter, counts } = await withRings("A", "B");
  expect(await chapter()).toMatchObject({ conceptsFound: true });
  expect((await chapter()).again).toBeUndefined();
  expect(await counts()).toEqual({ going: 2, staying: 0 });

  app.answerWith(finds([concept("c1", "C", 7)], [], [], { matched: [again("A", 8)] }), partsFor(1));
  await ask();
  expect(await names()).toEqual(["A", "B"]);

  expect(await reaches("found")).toEqual({ state: "found", outcome: { added: 1, stayed: 1, went: 1 } });
  expect(await names()).toEqual(["A", "C"]);
  expect(await app.pagesGiven(project, rings)).toEqual({ A: [8], C: [7] });
});

/** Has the Chapter looked through again with this found, by default one new Concept and nothing else. */
async function findAgain(rings: Awaited<ReturnType<typeof withRings>>, reply = finds([concept("c1", "New", 8)]), newOnes = 1) {
  rings.app.answerWith(reply, partsFor(newOnes));
  await rings.ask();
  return (await rings.reaches("found")).outcome;
}

test("what the Learner answered, corrected, edited or has a Thread on stays as it is, and only an untouched Concept goes", async () => {
  const all = await withRings("Answered", "Corrected", "Edited", "Untouched");
  const { app, project, idOf, names, counts } = all;
  const { learner } = app;
  const thread = await learner.mutation(api.threads.workOn, { concept: idOf("Answered") });
  const says = async (text: string, reply: string[]) => {
    app.answerWith(reply);
    await learner.mutation(api.messages.send, { thread, text });
    await app.until(() => learner.query(api.threads.get, { thread }), ({ concept }) => concept !== null);
    await vi.advanceTimersByTimeAsync(5000);
  };
  await says("Hi", [judged("other"), "What is it?", asks(1, "What is it?")]);
  await says("No idea.", [judged("dont_know"), "It is this."]);
  await learner.mutation(api.learnerModel.correct, { concept: idOf("Corrected"), says: "i_know_this" });
  await learner.mutation(api.conceptEdits.rename, { concept: idOf("Edited"), name: "Renamed" });
  const before = await app.concepts(project);
  expect(before.map(({ status }) => status)).toEqual(["learning", "mastered", "not_started", "not_started"]);
  expect(await counts()).toEqual({ going: 1, staying: 3 });

  expect(await findAgain(all)).toEqual({ added: 1, stayed: 3, went: 1 });

  expect(await names()).toEqual(["Answered", "Corrected", "Renamed", "New"]);
  expect((await app.concepts(project)).slice(0, 3)).toEqual(before.slice(0, 3));
});

test("a Concept that a Thread is on, is to go to, or has a question open on stays, though the Learner did nothing with it yet", async () => {
  const all = await withRings("Asked", "Chosen", "Offered");
  const { app, idOf, names } = all;
  const { learner } = app;
  const other = await learner.mutation(api.threads.workOn, { concept: idOf("Asked") });
  app.answerWith([judged("other"), "What is it?", asks(1, "What is it?")]);
  await learner.mutation(api.messages.send, { thread: other, text: "Hi" });
  await app.until(() => learner.query(api.threads.get, { thread: other }), ({ isAsking }) => isAsking);
  await learner.mutation(api.threads.workOn, { concept: idOf("Chosen") });

  expect(await findAgain(all)).toEqual({ added: 1, stayed: 2, went: 1 });
  expect(await names()).toEqual(["Asked", "Chosen", "New"]);
  expect((await learner.query(api.threads.get, { thread: other })).isAsking).toBe(true);
});

test("a Concept that the tutor is going to in a reply that is being written stays", async () => {
  const all = await withRings("On", "Going to", "Untouched");
  const { app, idOf, names, ask, reaches } = all;
  const { learner } = app;
  const thread = await learner.mutation(api.threads.workOn, { concept: idOf("On") });
  const concepts = [finds([concept("c1", "New", 8)]), partsFor(1)];
  const replies = [[looksUp({ concept: "Going to" })], [judged("other"), "On to that", 60_000, "."]];
  app.answerWith((request) => {
    const next = request.job === "tutoring" ? replies.shift()! : concepts.shift()!;
    return typeof next === "function" ? next(request) : next;
  });
  await learner.mutation(api.messages.send, { thread, text: "Take me to the next." });
  await vi.advanceTimersByTimeAsync(5000);

  await ask();
  expect((await reaches("found")).outcome).toEqual({ added: 1, stayed: 2, went: 1 });
  expect(replies).toEqual([]);
  expect(await names()).toEqual(["On", "Going to", "New"]);
  await app.until(() => learner.query(api.threads.get, { thread }), (now) => now.concept?._id === idOf("Going to"));
});

test("a deleted Concept stays deleted, found again or not, and can be brought back", async () => {
  const all = await withRings("Found", "Not found", "Untouched");
  const { app, project, rings, idOf, names } = all;
  const { learner } = app;
  for (const name of ["Found", "Not found"]) await learner.mutation(api.conceptEdits.remove, { concept: idOf(name) });

  // It is no new one, and isn't counted.
  expect(await findAgain(all, finds([concept("c1", "New", 7)], [], [], { matched: [again("Found", 8)] }))).toEqual({ added: 1, stayed: 0, went: 1 });
  expect(await names()).toEqual(["New"]);
  for (const name of ["Found", "Not found"]) await learner.mutation(api.conceptEdits.bringBack, { concept: idOf(name) });
  expect(await names()).toEqual(["Found", "Not found", "New"]);
  expect(await app.pagesGiven(project, rings)).toEqual({ Found: [8], "Not found": [6], New: [7] });
});

test("the links that the Learner added or removed stay, and the Concepts at both ends", async () => {
  const app = learnerApp();
  const { project, source, rings } = await app.withBook();
  const four = ["A", "B", "C", "D", "E"].map((name, i) => concept(`c${i + 1}`, name, 5 + (i % 4)));
  app.answerWith(finds(four, [must("c1", "c2"), must("c4", "c5")]), partsFor(5));
  await app.reaches(await app.start(rings), "found");
  await (await editorOf(app, project, "B")).remove("A");
  await (await editorOf(app, project, "C")).add("B");

  // The model says again what the Learner removed, by way of a new Concept, and would close a loop with what they added.
  const links = [must("c1", "B"), must("C", "c1")];
  app.answerWith(finds([concept("c1", "New", 8)], links, [], { matched: ["A", "B", "C"].map((name) => again(name, 6)) }), partsFor(1));
  await app.learner.mutation(api.findAgain.start, { chapter: rings });
  await app.until(() => app.learner.query(api.chapters.list, { source }), ({ chapters }) => chapters[1]?.again?.state === "found");

  expect(await app.needs(project)).toEqual({ A: [], B: ["New"], C: ["B"], New: [] });
  await (await editorOf(app, project, "B")).undo();
  expect(await app.needs(project)).toEqual({ A: [], B: ["A", "New"], C: ["B"], New: [] });
});

test("a Concept stays that an idea turned out to be which the Learner had removed, so that can be undone", async () => {
  const app = learnerApp();
  const { project, source, rings, fields } = await app.withBook();
  const field = { ...definition, name: "Field", section: "3.1 Definition of a field", quote: wordsOn(9), pages: [9] };
  const needsIdeals = { name: "Ideals", section: "2.1 Definition of a ring", needed_by: ["c1"], why: "It is built on it.", quote: wordsOn(9), strength: "must" };
  app.answerWith(finds([field], [], [needsIdeals]), partsFor(1));
  await app.reaches(await app.start(fields), "found");
  await (await editorOf(app, project, "Field")).removeIdea("Ideals");
  app.answerWith(finds([concept("c1", "Ideal", 7)], [], [], { reliedOn: { Ideals: "c1" } }), partsFor(1));
  await app.reaches(await app.start(rings), "found");
  expect(await app.learner.query(api.findAgain.counts, { chapter: rings })).toEqual({ going: 0, staying: 1 });

  app.answerWith(finds([concept("c1", "New", 8)]), partsFor(1));
  await app.learner.mutation(api.findAgain.start, { chapter: rings });
  await app.until(() => app.learner.query(api.chapters.list, { source }), ({ chapters }) => chapters[1]?.again?.state === "found");
  expect(await app.needs(project)).toMatchObject({ Field: [] });
  await (await editorOf(app, project, "Field")).undo();
  expect(await app.needs(project)).toMatchObject({ Field: ["Ideal"] });
});

test("a merged Concept stays merged and gets new pages for each half that is found, and an undo parts them with those", async () => {
  const all = await withRings("Kept", "Other", "Untouched");
  const { app, project, rings, idOf, names } = all;
  const { learner } = app;
  await learner.mutation(api.conceptEdits.merge, { concept: idOf("Kept"), other: idOf("Other"), pairs: [] });

  expect(await findAgain(all, finds([], [], [], { matched: [again("Kept", 7), again("Other", 8)] }))).toEqual({ added: 0, stayed: 1, went: 1 });
  expect(await names()).toEqual(["Kept"]);
  expect(await app.pagesGiven(project, rings)).toEqual({ Kept: [7, 8], Other: [8] });
  // Only the other half is found this time.
  expect(await findAgain(all, finds([], [], [], { matched: [again("Other", 5)] }))).toEqual({ added: 0, stayed: 1, went: 0 });
  expect(await app.pagesGiven(project, rings)).toEqual({ Kept: [7, 5], Other: [5] });

  await (await editorOf(app, project, "Kept")).undo();
  expect(await names()).toEqual(["Kept", "Other"]);
  expect(await app.pagesGiven(project, rings)).toEqual({ Kept: [7], Other: [5] });
});

test("both halves of a split stay, and the whole has the new pages after an undo", async () => {
  const all = await withRings("Whole", "Untouched");
  const { app, project, rings, idOf, names } = all;
  const { learner } = app;
  const [whole] = await app.concepts(project);
  await learner.mutation(api.conceptEdits.split, { concept: idOf("Whole"), moved: [whole!.parts[1]!.id], name: "Half" });

  expect(await findAgain(all, finds([], [], [], { matched: [again("Whole", 8)] }))).toEqual({ added: 0, stayed: 2, went: 1 });
  expect(await app.pagesGiven(project, rings)).toEqual({ Whole: [8], Half: [5] });
  await (await editorOf(app, project, "Whole")).undo();
  expect(await names()).toEqual(["Whole"]);
  expect((await app.pagesGiven(project, rings)).Whole).toEqual([8]);
  expect(await findAgain(all, finds([], [], [], { matched: [again("Whole", 7)] }))).toEqual({ added: 0, stayed: 1, went: 0 });
  expect((await app.pagesGiven(project, rings)).Whole).toEqual([7]);
});

test("a Chapter that isn't the same as a Concept keeps its own version, and an undo then brings no old pages back", async () => {
  const app = learnerApp();
  const { project, source, groups, rings } = await app.withBook();
  app.answerWith(finds([group]), partsFor(1));
  await app.reaches(await app.start(groups), "found");
  app.answerWith(finds([ideal], [], [], { matched: [again("Groups", 5)] }), partsFor(1));
  await app.reaches(await app.start(rings), "found");
  const [old] = await app.concepts(project);
  app.answerWith(version("Groups of numbers"));
  await app.learner.action(api.unmatchStep.notTheSame, { concept: old!._id, chapter: rings });

  // The model takes the two for the same again.
  app.answerWith(finds([], [], [], { matched: [again("Groups", 8), again("Ideals", 7)] }));
  await app.learner.mutation(api.findAgain.start, { chapter: rings });
  await app.until(() => app.learner.query(api.chapters.list, { source }), ({ chapters }) => chapters[1]?.again?.state === "found");

  expect((await app.concepts(project)).map(({ name, alsoIn }) => [name, alsoIn])).toEqual([["Groups", []], ["Ideals", []], ["Groups of numbers", []]]);
  expect(await app.pagesGiven(project, rings)).toEqual({ Groups: [], Ideals: [7], "Groups of numbers": [8] });
  await (await editorOf(app, project, "Groups")).undo();
  expect(await app.pagesGiven(project, rings)).toMatchObject({ Groups: [8] });
});

test("a long Chapter gives its own version of a Concept the pages from each stretch", async () => {
  const app = learnerApp();
  const { project, source, groups, rings } = await app.withBook();
  app.answerWith(finds([group]), partsFor(1));
  await app.reaches(await app.start(groups), "found");
  app.answerWith(finds([ideal], [], [], { matched: [again("Groups", 5)] }), partsFor(1));
  await app.reaches(await app.start(rings), "found");
  const [old] = await app.concepts(project);
  app.answerWith(version("Groups of numbers"));
  await app.learner.action(api.unmatchStep.notTheSame, { concept: old!._id, chapter: rings });

  await app.lengthen(source, LONG);
  app.answerWith(finds([], [], [], { matched: [again("Groups", 5)] }), finds([], [], [], { matched: [again("Groups", 8)] }));
  await app.learner.mutation(api.findAgain.start, { chapter: rings });
  await app.until(() => app.learner.query(api.chapters.list, { source }), ({ chapters }) => chapters[1]?.again?.state === "found");
  expect(await app.pagesGiven(project, rings)).toMatchObject({ Groups: [], "Groups of numbers": [5, 8] });
});

test("one that was on the map from another Chapter and is found here too now didn't stay, and isn't new", async () => {
  const all = await withRings("A");
  const { app, project, groups, rings } = all;
  app.answerWith(finds([group]), partsFor(1));
  await app.reaches(await app.start(groups), "found");
  expect(await findAgain(all, finds([], [], [], { matched: [again("A", 5), again("Groups", 6)] }))).toEqual({ added: 0, stayed: 1, went: 0 });
  expect(await app.pagesGiven(project, rings)).toEqual({ A: [5], Groups: [6] });
});

test("a Concept that another Chapter teaches too stays, and one that only this Chapter still teaches is found first where it was", async () => {
  const all = await withRings("Shared", "Untouched");
  const { app, project, groups, rings, names } = all;
  app.answerWith(finds([], [], [], { matched: [{ ...again("Shared", 1), section: "1.1 Definition of a group" }] }));
  await app.reaches(await app.start(groups), "found");

  expect(await findAgain(all)).toEqual({ added: 1, stayed: 1, went: 1 });
  expect(await names()).toEqual(["Shared", "New"]);
  expect(await findAgain(all, finds([], [], [], { matched: [again("Shared", 6)] }))).toEqual({ added: 0, stayed: 1, went: 1 });
  expect((await app.concepts(project)).map(({ chapter, alsoIn }) => [chapter, alsoIn])).toEqual([[rings, [groups]]]);
  expect(await app.pagesGiven(project, rings)).toEqual({ Shared: [6] });
});

test("if it fails, nothing has changed, and the Learner can try again or put that away", async () => {
  const all = await withRings("A", "B");
  const { app, project, source, thread, ask, reaches, chapter } = all;
  const saved = await app.saved(project);
  app.answerWith(["Here are the Concepts."]);
  await ask();
  expect(await reaches("waiting")).toMatchObject({ problem: { message: "The model's list of Concepts made no sense." } });
  // Pressed while it waits, it is tried now, and there is still only one.
  await ask();
  expect((await chapter()).again).toMatchObject({ state: "finding" });
  await ask();
  expect(await reaches("not_found")).toMatchObject({ problem: { message: "The model's list of Concepts made no sense." } });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await app.saved(project)).toEqual(saved);
  expect(await app.progress(thread)).toMatchObject({ state: "found", added: 2 });
  // The Chapter isn't one that the whole book's button has left to do.
  expect((await app.learner.query(api.wholeBook.get, { source })).chapters).toMatchObject({ left: 2, failed: [] });

  await findAgain(all);
  expect((await chapter()).again).toMatchObject({ state: "found" });
  await app.learner.mutation(api.findAgain.dismiss, { chapter: all.rings });
  expect((await chapter()).again).toBeUndefined();
  expect(await chapter()).toMatchObject({ conceptsFound: true, isStarted: true });
});

test("while it is under way, the map stays as it is and the Chapter can be taught", async () => {
  const { app, thread, ask, names, idOf } = await withRings("A", "B");
  app.answerWith([60_000]);
  await ask();
  await vi.advanceTimersByTimeAsync(5000);
  expect(await names()).toEqual(["A", "B"]);
  expect(await app.progress(thread)).toMatchObject({ state: "found", added: 2 });
  expect((await app.learner.query(api.threads.get, { thread })).offer).toMatchObject({ _id: idOf("A") });
});

test("a long Chapter changes nothing until its last stretch, and each stretch knows what the ones before found", async () => {
  const all = await withRings("First", "Second", "Neither");
  const { app, project, source, rings, ask, names, reaches } = all;
  await app.lengthen(source, LONG);
  const saved = await app.saved(project);
  const shown: number[][] = [];
  const busy = [{ message: "Busy.", until: Date.now() + 60 * 60_000 }];
  app.answerWith(
    noting(shown, finds([concept("c1", "New", 6)], [must("First", "c1")], [], { matched: [again("First", 5)] })),
    partsFor(1),
    busy,
  );
  await ask();
  await reaches("waiting");
  expect(await app.saved(project)).toEqual(saved);

  app.answerWith(
    noting(shown, finds([concept("c1", "Newer", 7)], [must("New", "c1")], [], { matched: [again("Second", 8), again("New", 8)] })),
    partsFor(1),
  );
  await ask();
  expect((await reaches("found")).outcome).toEqual({ added: 2, stayed: 2, went: 1 });
  expect(shown).toEqual([[5, 6, 7], [7, 8]]);
  expect(await names()).toEqual(["First", "Second", "New", "Newer"]);
  expect(await app.needs(project)).toEqual({ First: [], Second: [], New: ["First"], Newer: ["New"] });
  expect(await app.pagesGiven(project, rings)).toEqual({ First: [5], Second: [8], New: [6, 8], Newer: [7] });
});

test("if the last stretch of a long Chapter fails, nothing has changed", async () => {
  const { app, project, source, ask, reaches } = await withRings("A", "B");
  await app.lengthen(source, LONG);
  const saved = await app.saved(project);
  app.answerWith(finds([concept("c1", "New", 6)]), partsFor(1), ["Here are the Concepts."]);
  await ask();
  await reaches("not_found");
  expect(await app.saved(project)).toEqual(saved);
  // Several times what it takes alone, because all files run at the same time.
}, 20_000);

test("a long Chapter starts over if another one has changed the map between its stretches", async () => {
  const { app, project, source, fields, ask, names, reaches } = await withRings("A", "B");
  await app.lengthen(source, LONG);
  app.answerWith(finds([concept("c1", "New", 6)]), partsFor(1), [{ message: "Busy.", until: Date.now() + 60 * 60_000 }]);
  await ask();
  await reaches("waiting");
  app.answerWith(finds([{ ...definition, name: "New", section: "3.1 Definition of a field", quote: wordsOn(9), pages: [9] }]), partsFor(1));
  await app.reaches(await app.start(fields), "found");

  const shown: number[][] = [];
  app.answerWith(noting(shown, finds([], [], [], { matched: [again("New", 6)] })), noting(shown, finds([])));
  await ask();
  expect((await reaches("found")).outcome).toEqual({ added: 0, stayed: 0, went: 2 });
  expect(shown).toEqual([[5, 6, 7], [7, 8]]);
  expect(await names()).toEqual(["New"]);
  expect((await app.concepts(project))[0]).toMatchObject({ chapter: fields });
});

test("a Thread on a Concept gets its new pages with the next message", async () => {
  const all = await withRings("A");
  const { app, idOf } = all;
  const { learner } = app;
  const thread = await learner.mutation(api.threads.workOn, { concept: idOf("A") });
  const sent: string[] = [];
  const says = async (text: string) => {
    app.answerWith((request) => {
      sent.push(request.messages.at(-1)!.text);
      return [judged("other"), "Go on."];
    });
    await learner.mutation(api.messages.send, { thread, text });
    await vi.advanceTimersByTimeAsync(5000);
  };
  await says("Hi");
  expect(sent.at(-1)).toContain(wordsOn(5));
  await says("And?");
  expect(sent.at(-1)).not.toContain(wordsOn(5));

  await findAgain(all, finds([], [], [], { matched: [again("A", 7)] }));
  await says("And now?");
  expect(sent.at(-1)).toContain(wordsOn(7));
  expect(sent.at(-1)).not.toContain(wordsOn(5));
  // With the same pages once more, there is nothing new to give.
  await findAgain(all, finds([], [], [], { matched: [again("A", 7)] }));
  await says("Yes?");
  expect(sent.at(-1)).not.toContain(wordsOn(7));
});

test("only a Chapter whose Concepts were found can be looked through again, and only by its owner", async () => {
  const { app, rings, fields } = await withRings("A");
  await expect(app.learner.mutation(api.findAgain.start, { chapter: fields })).rejects.toMatchObject({ data: { code: "NOT_FOUND_YET" } });
  const other = app.t.withIdentity({ subject: "other" });
  const refused = { data: { code: "NO_CHAPTER" } };
  await expect(other.mutation(api.findAgain.start, { chapter: rings })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.findAgain.dismiss, { chapter: rings })).rejects.toMatchObject(refused);
  await expect(other.query(api.findAgain.counts, { chapter: rings })).rejects.toMatchObject(refused);
});
