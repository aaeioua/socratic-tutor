// Deleting a Concept and bringing it back: where it goes out of sight, and what its Threads, Reviews
// and links do. What a Chapter does that teaches a deleted one is in concepts.test.ts.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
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

type App = Awaited<ReturnType<typeof learnerInThread>>;
const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const today = () => dayIn("UTC")(Date.now());

/** A Project with these Concepts besides the one being taught, and what the Learner does with them. */
async function withConcepts(app: App, ...names: string[]) {
  const { learner, project, t } = app;
  const ids: Record<string, Id<"concepts">> = { Taught: (await app.concept())._id };
  for (const [i, name] of names.entries()) {
    const n = 200 + i;
    ids[name] = await app.addConcept(name, [{ n, printed: `${n}`, text: `All about ${name}.` }]);
  }
  const idOf = (name: string) => ids[name]!;
  const nameOf = (id: Id<"concepts">) => Object.keys(ids).find((name) => ids[name] === id)!;
  const does = async (edit: Promise<unknown>) => {
    await edit;
    await seconds(1);
  };
  const list = () => learner.query(api.concepts.list, { project });
  const record = (name: string) => learner.query(api.learnerModel.get, { concept: idOf(name) });
  return {
    idOf,
    list,
    record,
    names: async () => (await list()).map(({ _id }) => nameOf(_id)),
    deleted: async () => (await learner.query(api.concepts.deleted, { project })).map(({ _id }) => nameOf(_id)),
    /** Every link on the map, in alphabetical order. "A B" says that A needs B, or the idea B. */
    links: async () =>
      (await list())
        .flatMap(({ _id, needs, needsAhead }) => [...needs.map(nameOf), ...needsAhead.map(({ idea }) => idea)].map((one) => `${nameOf(_id)} ${one}`))
        .toSorted(),
    /** The app's own links, oldest first. */
    async linked(...links: string[]) {
      for (const link of links) {
        const [concept, prerequisite] = link.split(" ").map(idOf);
        await t.run((ctx) =>
          ctx.db.insert("links", {
            owner: "learner", project, concept: concept!, prerequisite: { concept: prerequisite! },
            reason: "Built on it.", quote: "words", addedBy: "app",
          }),
        );
        await seconds(1);
      }
    },
    add: (name: string, needed: string) =>
      does(learner.mutation(api.conceptEdits.addPrerequisite, { concept: idOf(name), prerequisite: idOf(needed) })),
    unlink: (name: string, needed: string) =>
      does(learner.mutation(api.conceptEdits.removePrerequisite, { concept: idOf(name), prerequisite: { concept: idOf(needed) } })),
    undo: async (name: string) =>
      does(learner.mutation(api.conceptEdits.undo, { concept: idOf(name), edit: (await record(name)).lastEdit!._id })),
    knows: (name: string) => does(learner.mutation(api.learnerModel.correct, { concept: idOf(name), says: "i_know_this" })),
    remove: (name: string) => does(learner.mutation(api.conceptEdits.remove, { concept: idOf(name) })),
    bringBack: (name: string) => does(learner.mutation(api.conceptEdits.bringBack, { concept: idOf(name) })),
    dropped: async (name: string) =>
      (await record(name)).dropped.map(({ concept, prerequisite, addedBy }) => `${nameOf(concept)} ${nameOf(prerequisite)}, ${addedBy}'s`),
  };
}

test("a deleted Concept is out of the list and the counts, and comes back as it was", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right", asks(2, "Is a kernel normal?")));
  const map = await withConcepts(app, "A");
  await map.linked("A Taught");
  await map.knows("Taught");
  const [before, record] = [await map.list(), await map.record("Taught")];
  const count = async () => (await app.learner.action(api.projects.contents, { project: app.project })).concepts;

  await map.remove("Taught");
  expect(await map.names()).toEqual(["A"]);
  expect(await map.links()).toEqual([]);
  expect(await map.deleted()).toEqual(["Taught"]);
  expect(await count()).toBe(1);

  await map.bringBack("Taught");
  expect(await map.list()).toEqual(before);
  expect(await map.record("Taught")).toEqual(record);
  expect(await map.deleted()).toEqual([]);
  expect(await count()).toBe(2);
  // Pressed once more, it changes nothing.
  await map.bringBack("Taught");
  const types = (await app.log()).map(({ type }) => type as string);
  expect(types).toEqual(["result", "correction", "edit", "undo"]);
});

test("a deleted Concept can't be edited, corrected or worked on, and only its owner can delete it or bring it back", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A");
  const concept = map.idOf("A");
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.mutation(api.conceptEdits.remove, { concept })).rejects.toThrow("NO_CONCEPT");
  await expect(app.t.query(api.concepts.deleted, { project: app.project })).rejects.toThrow("NOT_SIGNED_IN");
  await expect(other.query(api.concepts.deleted, { project: app.project })).rejects.toThrow("NO_PROJECT");
  await map.remove("A");
  await expect(other.mutation(api.conceptEdits.bringBack, { concept })).rejects.toThrow("NO_CONCEPT");
  await expect(map.knows("A")).rejects.toThrow("CONCEPT_DELETED");
  await expect(map.add("Taught", "A")).rejects.toThrow("CONCEPT_DELETED");
  await expect(app.learner.mutation(api.conceptEdits.rename, { concept, name: "B" })).rejects.toThrow("CONCEPT_DELETED");
  await expect(app.learner.mutation(api.threads.workOn, { concept, thread: app.thread })).rejects.toThrow("CONCEPT_DELETED");
});

test("after it is back, the Learner can undo what they edited before", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A");
  await app.learner.mutation(api.conceptEdits.rename, { concept: map.idOf("A"), name: "Renamed" });
  await seconds(1);
  await map.remove("A");
  await map.bringBack("A");
  await map.undo("A");
  expect((await map.list()).map(({ name }) => name)).toEqual(["Normal subgroup", "A"]);
});

test("it isn't the next Concept, and the tutor isn't told of it", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "Aaa", "Bbb", "Ccc");
  await map.knows("Ccc");
  await map.remove("Aaa");
  await map.remove("Ccc");
  await app.says("Yes.", reply("right", asks(2, "Are kernels normal?")));
  await app.says("Always.", reply("right", asks(1, "And here?")));
  await app.says("Yes.", reply("right"));
  const sent = app.requests.at(-1)!.messages.slice(2).map(({ text }) => text).join("\n");
  expect(sent).toMatch(/^right: .*mastered.*"Bbb"/m);
  // Their Chapters are still in the book, by their titles.
  expect(sent).not.toMatch(/(?<!All about )(Aaa|Ccc)/);

  // Nor can it go there by the name.
  await app.says("Take Aaa.", [finds({ concept: "Aaa" })], reply("other"));
  expect(lastSent(app)).toContain('There is no Concept named "Aaa"');
});

test("what needed it needs what it needed, also through several, until they are back", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D");
  await map.linked("A B", "B C", "C D");
  await map.remove("B");
  expect(await map.links()).toEqual(["A C", "C D"]);
  await map.remove("C");
  expect(await map.links()).toEqual(["A D"]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "B D"]);
  await map.bringBack("C");
  expect(await map.links()).toEqual(["A B", "B C", "C D"]);
});

test("what needed it needs the ideas from later Chapters that it needed", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", "B");
  await map.linked("A B");
  await app.t.run(async (ctx) => {
    const [chapter] = await ctx.db.query("chapters").take(1);
    await ctx.db.insert("links", {
      owner: "learner", project: app.project, concept: map.idOf("B"),
      prerequisite: { chapter: chapter!._id, section: "1.1", idea: "Sets" }, reason: "It is one.", quote: "words", addedBy: "app",
    });
  });
  await map.remove("B");
  expect(await map.links()).toEqual(["A Sets"]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "B Sets"]);
});

test("a link that is there already isn't repeated, and stays when the Concept is back", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C");
  await map.linked("A B", "B C", "A C");
  await map.remove("B");
  expect((await map.list()).find(({ _id }) => _id === map.idOf("A"))!.needs).toEqual([map.idOf("C")]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "A C", "B C"]);
});

test("a link in place of a deleted Concept can be removed, which stays so, or be made the Learner's own", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D");
  await map.linked("A B", "B C", "D B");
  await map.remove("B");
  expect(await map.links()).toEqual(["A C", "D C"]);
  await map.unlink("A", "C");
  await map.add("D", "C");
  expect(await map.links()).toEqual(["D C"]);
  await map.undo("A");
  expect(await map.links()).toEqual(["A C", "D C"]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "B C", "D B", "D C"]);
});

test("a link that the Learner removed doesn't come back by deleting what is between", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C");
  await map.linked("A B", "B C", "A C");
  await map.unlink("A", "C");
  await map.remove("B");
  expect(await map.links()).toEqual([]);
});

test("deleting what the Learner said isn't needed doesn't bring in what that needs", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C", "D");
  await map.linked("A B", "B C", "C D");
  await map.remove("B");
  await map.unlink("A", "C");
  await map.remove("C");
  expect(await map.links()).toEqual([]);
  await map.bringBack("C");
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "B C", "C D"]);
});

test("the app drops a link in place of a deleted Concept if the Learner's closes a loop with it, and then one of its own when that is back", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C");
  await map.linked("A B", "B C");
  await map.remove("B");
  await map.add("C", "A");
  expect(await map.links()).toEqual(["C A"]);
  expect(await map.dropped("C")).toEqual(["A C, app's"]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "C A"]);
  expect(await map.dropped("B")).toEqual(["B C, app's"]);
});

test("a link of the Learner's that would close a loop of their own when its Concept is back stays away until there is room", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C");
  await map.add("A", "B");
  await map.add("B", "C");
  await map.remove("B");
  await map.add("C", "A");
  await map.bringBack("B");
  expect(await map.links()).toEqual(["A B", "C A"]);
  expect(await map.dropped("B")).toEqual(["B C, learner's"]);
  await map.unlink("C", "A");
  expect(await map.links()).toEqual(["A B", "B C"]);
});

test("undoing a link to a deleted Concept takes that away when it is back", async () => {
  const map = await withConcepts(await learnerInThread(), "A", "B", "C");
  await map.linked("B C");
  await map.add("A", "B");
  await map.remove("B");
  expect(await map.links()).toEqual(["A C"]);
  await map.undo("A");
  expect(await map.links()).toEqual([]);
  await map.bringBack("B");
  expect(await map.links()).toEqual(["B C"]);
});

test("a Thread on it goes on without a Concept, and its open question is dropped", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  await app.says("No.", reply("wrong", asks(1, "Which cosets?")));
  await map.remove("Taught");
  const shown = () => app.learner.query(api.threads.get, { thread: app.thread });
  expect(await shown()).toMatchObject({ isAsking: false, offer: { name: "A" } });
  expect((await shown()).concept).toBeUndefined();
  // What was said and recorded there can still be read.
  expect((await app.read()).map(({ result }) => result && [result.part, result.outcome])).toContainEqual(["what it says", "miss"]);

  const before = await app.log();
  await app.says("These.", reply("right"));
  expect(lastSent(app)).toContain("No Concept has been chosen for this Thread yet.");
  expect(await app.log()).toEqual(before);

  // Once it is back, the Thread doesn't take the question up again.
  await map.bringBack("Taught");
  expect(await shown()).toMatchObject({ isAsking: false });
  expect((await shown()).concept).toBeUndefined();
});

test("a Concept that is deleted while its reply is written gets nothing from it", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  app.willAnswer([judged("right"), "Right. ", 3000, "Is a kernel normal?", asks(2, "Is a kernel normal?")]);
  await app.send("Yes.");
  await seconds(1);
  await map.remove("Taught");
  await app.replyEnds();
  expect((await app.log()).filter(({ type }) => type === "result")).toEqual([]);
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Right. Is a kernel normal?", status: "complete" });
  await app.says("Always.", reply("right"));
  expect(lastSent(app)).toContain("No Concept has been chosen");
});

test("no answer counts for a question from before a deletion, also if the Concept is back by then", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app);
  app.willAnswer([judged("right"), "Right. ", 3000, "Is a kernel normal?", asks(2, "Is a kernel normal?")]);
  await app.send("Yes.");
  await seconds(1);
  await map.remove("Taught");
  await app.replyEnds();
  await map.bringBack("Taught");
  expect(await app.isAsking()).toBe(false);
  await app.says("Always.", reply("right"));
  expect((await app.log()).filter(({ type }) => type === "result")).toEqual([]);
});

test("a reply that goes to a Concept which is deleted meanwhile leaves nothing open", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  app.willAnswer([finds({ concept: "A" })], [judged("other"), "On to A. ", 3000, "What is A?", asks(1, "What is A?")]);
  await app.send("Take A.");
  await seconds(1);
  await map.remove("A");
  await app.replyEnds();
  expect(await app.isAsking()).toBe(false);
  await app.says("Yes.", reply("right"));
  expect((await app.log()).filter(({ type }) => type === "result")).toEqual([]);
});

test("a Concept that the Learner chose and then deleted isn't begun", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  await app.learner.mutation(api.threads.workOn, { concept: map.idOf("A"), thread: app.thread });
  await map.remove("A");
  expect(await app.isAsking()).toBe(true);
  await app.says("Yes.", reply("right"));
  expect(await app.concept()).toMatchObject({ name: "Normal subgroup" });
  expect(await app.outcomes()).toContainEqual(["right", "pass"]);
});

test("an edited last message doesn't take the Thread back to a deleted Concept", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app, "A");
  await app.says("No.", reply("wrong", asks(1, "Which cosets?")));
  const sent = (await app.read()).findLast(({ role }) => role === "learner")!;
  await map.remove("Taught");
  app.willAnswer(reply("right"));
  await app.learner.mutation(api.messages.edit, { message: sent._id, text: "Yes." });
  await app.replyEnds();
  expect(lastSent(app)).toContain("No Concept has been chosen");
  expect((await app.log()).filter(({ type }) => type === "result")).toHaveLength(1);
});

/** A Learner in a Review of A, B and C, with the question on A open. */
async function learnerInReview() {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", "B", "C");
  for (const name of ["A", "B", "C"]) {
    await map.knows(name);
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
  }
  vi.setSystemTime(new Date("2027-05-01T12:00Z"));
  const offer = () => app.learner.query(api.reviews.offer, { project: app.project, today: today() });
  expect(await offer()).toEqual({ count: 3 });
  app.willAnswer(reply("other", asks(1, "What of A?")));
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
  await app.replyEnds();
  const place = async () => (await app.learner.query(api.threads.get, { thread: app.thread })).review;
  return { app, map, offer, place };
}

test("a deleted Concept isn't offered for a Review", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A");
  await map.knows("A");
  vi.setSystemTime(new Date("2027-05-01T12:00Z"));
  await map.remove("A");
  expect(await app.learner.query(api.reviews.offer, { project: app.project, today: today() })).toBeNull();
});

test("a Review goes on to its next question that is on the map", async () => {
  const { app, map, offer, place } = await learnerInReview();
  await map.remove("A");
  await map.remove("B");
  expect(await offer()).toEqual({ count: 1, unfinished: true });
  await app.says("Because.", reply("other", asks(1, "What of C?")));
  expect(await app.concept()).toMatchObject({ name: "C" });
  expect(await place()).toEqual({ n: 3, of: 3, isDone: false });
  expect((await app.log()).filter(({ type }) => type === "result")).toEqual([]);
});

test("a Review is done if the Learner deletes all that was left, and it stays a Review", async () => {
  const { app, map, offer, place } = await learnerInReview();
  await app.says("Because.", reply("right", asks(1, "What of B?")));
  await map.remove("B");
  await map.remove("C");
  expect(await offer()).toEqual({ count: 1 });
  await app.says("Because.", reply("other"));
  expect(await place()).toMatchObject({ isDone: true });
  expect(await app.isAsking()).toBe(false);
  expect(lastSent(app)).not.toContain("The Concept to begin with");
  // It can still go on with what is Due.
  app.willAnswer(reply("other", asks(2, "What else of A?")));
  await app.learner.mutation(api.reviews.goOn, { thread: app.thread, today: today() });
  await app.replyEnds();
  expect(await app.concept()).toMatchObject({ name: "A" });
});
