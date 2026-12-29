// The Learner's edits of a Concept, and what they do to its record and to its Threads.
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

const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const ON_SECOND = asks(2, "Is a kernel normal?", "Always.");
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

type App = Awaited<ReturnType<typeof learnerInThread>>;
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const today = () => dayIn("UTC")(Date.now());

/** What the Learner does in the screen for a Concept. */
function editor({ learner }: App, concept: Id<"concepts">) {
  const record = () => learner.query(api.learnerModel.get, { concept });
  const does = async (edit: Promise<unknown>) => {
    await edit;
    await seconds(1);
  };
  return {
    record,
    rename: (name: string) => does(learner.mutation(api.conceptEdits.rename, { concept, name })),
    reword: (part: string, text: string) => does(learner.mutation(api.conceptEdits.reword, { concept, part, text })),
    add: (text: string) => does(learner.mutation(api.conceptEdits.addPart, { concept, text })),
    remove: (part: string) => does(learner.mutation(api.conceptEdits.removePart, { concept, part })),
    async undo() {
      await does(learner.mutation(api.conceptEdits.undo, { concept, edit: (await record()).lastEdit!._id }));
    },
    correct: () => does(learner.mutation(api.learnerModel.correct, { concept, says: "i_know_this" })),
    states: async () => (await record()).parts.map(({ text, state }) => [text, state]),
  };
}
const edits = async (app: App) => editor(app, (await app.concept())._id);

/** What the list says of the Concept being taught. */
async function listed(app: App) {
  const { _id } = await app.concept();
  return (await app.learner.query(api.concepts.list, { project: app.project })).find((one) => one._id === _id)!;
}

/** Has the Concept being taught mastered by three passes. */
async function masters(app: App) {
  await app.says("Yes, its cosets agree.", reply("right", ON_SECOND));
  await app.says("Always.", reply("right", ON_FIRST));
  await app.says("Yes.", reply("right"));
  expect((await listed(app)).status).toBe("mastered");
}

test("a new name and new words show everywhere, and leave the record alone", async () => {
  const app = await learnerWithQuestion();
  await masters(app);
  const { status, reviewDates } = await listed(app);
  const { estimate, parts } = await app.details();
  const edit = await edits(app);

  await edit.rename("  Normal   subgroups ");
  await edit.reword("part-a", "what it\nmeans");

  expect(await app.concept()).toMatchObject({ name: "Normal subgroups", parts: [{ id: "part-a", text: "what it means", state: "passed" }, { id: "part-b" }] });
  expect(await listed(app)).toMatchObject({ name: "Normal subgroups", status, reviewDates });
  expect(await app.details()).toMatchObject({ estimate, parts: [{ ...parts[0], text: "what it means" }, parts[1]] });
  expect((await app.read()).findLast(({ result }) => result)?.result?.part).toBe("what it means");

  await edit.undo();
  await edit.undo();
  expect(await listed(app)).toMatchObject({ name: "Normal subgroup", parts: [{ id: "part-a", text: "what it says" }, { id: "part-b" }] });
  expect((await edit.record()).lastEdit).toBeUndefined();
});

test("an added Part has to be passed too, and undoing it gives the mastery back", async () => {
  const app = await learnerWithQuestion();
  await masters(app);
  const before = await listed(app);
  const edit = await edits(app);

  await edit.add("how to test it");
  expect(await listed(app)).toMatchObject({ status: "learning", reviewDates: before.reviewDates });
  await edit.undo();
  expect(await listed(app)).toEqual(before);

  await edit.add("how to test it");
  await app.says("Go on", reply("other", asks(3, "How do you test it?")));
  await app.says("By conjugates.", reply("right"));
  expect(await listed(app)).toMatchObject({ status: "mastered" });
  expect((await listed(app)).reviewDates).toHaveLength(3);
});

test("what was answered on an added Part counts for nothing once that is undone, but can still be read", async () => {
  const app = await learnerWithQuestion();
  await masters(app);
  const before = await app.details();
  const edit = await edits(app);
  await edit.add("how to test it");
  await app.says("Go on", reply("other", asks(3, "How do you test it?")));
  await app.says("No idea.", reply("wrong"));
  expect((await listed(app)).status).toBe("learning");

  await edit.undo();
  const { removed, ...after } = await edit.record();
  expect({ ...after, removed: [] }).toEqual(before);
  expect(removed).toMatchObject([{ text: "how to test it", results: [{ answer: "No idea.", outcome: "miss" }] }]);
});

test("\"I know this\" from before doesn't cover an added Part", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await edit.correct();
  await edit.add("how to test it");
  expect((await listed(app)).status).toBe("learning");
  expect((await edit.record()).parts.map(({ onWord }) => onWord)).toEqual([true, true, false]);
  await edit.correct();
  expect((await listed(app)).status).toBe("mastered");
});

test("removing the Part that was left completes the Concept, and undoing that brings it back with its answers", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right", ON_SECOND));
  await app.says("Never.", reply("wrong"));
  // From another side, so that the estimate gets there without the second Part.
  for (let i = 0; i < 4; i += 1) {
    await app.says("Ask me", reply("other", ON_FIRST));
    await app.says("Yes.", reply("right"));
  }
  const before = await edits(app).then((edit) => edit.record());
  expect(before.status).toBe("learning");
  const edit = await edits(app);

  await edit.remove("part-b");
  const without = await edit.record();
  expect(without).toMatchObject({ status: "mastered", estimate: before.estimate, parts: [{ id: "part-a" }] });
  // What was answered can still be read, there and in the Thread.
  expect(without.removed).toEqual([{ id: "part-b", text: "why kernels are normal", results: before.parts[1]!.results }]);
  expect((await app.read()).map(({ result }) => result?.part)).toContain("why kernels are normal");

  await edit.undo();
  expect(await edit.record()).toEqual(before);
});

test("edits are undone the latest first, each by an entry of its own", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await edit.add("how to test it");
  const [, , added] = (await app.concept()).parts;
  await edit.reword(added!.id, "how to check it");
  await edit.remove("part-a");
  await edit.remove(added!.id);

  const seen = [];
  while ((await edit.record()).lastEdit) {
    seen.push((await edit.record()).parts.map(({ id, text }) => [id, text]));
    await edit.undo();
  }
  const [a, b] = [["part-a", "what it says"], ["part-b", "why kernels are normal"]];
  expect(seen).toEqual([
    [b],
    [b, [added!.id, "how to check it"]],
    [a, b, [added!.id, "how to check it"]],
    [a, b, [added!.id, "how to test it"]],
  ]);
  expect((await edit.record()).parts.map(({ id, text }) => [id, text])).toEqual([a, b]);
  expect((await app.log()).map(({ type }) => type as string)).toEqual([...Array(4).fill("edit"), ...Array(4).fill("undo")]);
});

test("an edit is undone once, and only when it is the latest", async () => {
  const app = await learnerWithQuestion();
  const { _id: concept } = await app.concept();
  const edit = await edits(app);
  await edit.rename("One");
  const first = (await edit.record()).lastEdit!._id;
  await edit.rename("Two");
  const undo = (id: Id<"log">) => app.learner.mutation(api.conceptEdits.undo, { concept, edit: id });
  await expect(undo(first)).rejects.toThrow("NOT_LATEST");
  const second = (await edit.record()).lastEdit!._id;
  await undo(second);
  await expect(undo(second)).rejects.toThrow("NOT_LATEST");
  expect((await app.concept()).name).toBe("One");
});

test("an empty name or Part is refused, and so is removing the last Part", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await expect(edit.rename(" ")).rejects.toThrow("A concept needs a name.");
  await expect(edit.reword("part-a", " \n ")).rejects.toThrow("A part can't be empty.");
  await expect(edit.add("")).rejects.toThrow("A part can't be empty.");
  await expect(edit.remove("part-x")).rejects.toThrow("NO_PART");
  await edit.remove("part-a");
  await expect(edit.remove("part-b")).rejects.toThrow("A concept needs at least one part.");
  // The same words again are no edit.
  await edit.rename("Normal subgroup");
  await edit.reword("part-b", "why kernels are normal ");
  expect(await app.log()).toHaveLength(1);
});

test("another owner can't edit a Concept", async () => {
  const app = await learnerWithQuestion();
  const { _id: concept } = await app.concept();
  const other = app.t.withIdentity({ subject: "other" });
  await expect(other.mutation(api.conceptEdits.rename, { concept, name: "Mine" })).rejects.toThrow("NO_CONCEPT");
  await expect(app.t.mutation(api.conceptEdits.removePart, { concept, part: "part-a" })).rejects.toThrow("NOT_SIGNED_IN");
});

test("the tutor has the new names and Parts from the next message", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await edit.rename("Invariant subgroup");
  await edit.reword("part-a", "what it means");
  await edit.add("how to test it");
  await app.says("Go on", reply("other"));
  const sent = lastSent(app);
  // Also the list of all Concepts, which a Thread otherwise gets only once.
  expect(sent).toMatch(/<book_contents>[^]*- Invariant subgroup/);
  expect(sent).toMatch(/Concept: Invariant subgroup\. [^]*1\. what it means [^]*2\. why kernels are normal [^]*3\. how to test it \(not asked about yet\)/);
  expect(sent).not.toContain("Normal subgroup\n");
});

test("the question on a removed Part is dropped and logs nothing", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await edit.remove("part-a");
  expect(await app.isAsking()).toBe(false);

  await app.says("Yes, because its cosets agree.", reply("right", asks(1, "Is a kernel normal?")));
  expect(lastSent(app)).toContain("No question is open.");
  expect(await app.outcomes()).toEqual([[undefined, undefined]]);

  // The new one is on the Part that is the first now.
  await app.says("Always.", reply("right"));
  expect(await edit.states()).toEqual([["why kernels are normal", "passed"]]);
});

test("a dropped question doesn't come back when the Part does", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  await edit.remove("part-a");
  await app.says("Hm.", reply("other"));
  await edit.undo();
  expect(await app.isAsking()).toBe(false);
});

test("an answer that was sent before its Part was removed is still logged", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  app.willAnswer([judged("wrong"), "Not ", 5000, "so.", asks(1, "And here?")]);
  await app.send("No.");
  await seconds(1);
  await edit.remove("part-a");
  await app.replyEnds();

  const { removed, parts } = await edit.record();
  expect(removed).toMatchObject([{ id: "part-a", results: [{ answer: "No.", outcome: "miss" }] }]);
  expect(parts).toMatchObject([{ id: "part-b", results: [] }]);
  // The smaller question was on the Part that is gone.
  expect(await app.isAsking()).toBe(false);
  await edit.undo();
  expect(await edit.states()).toEqual([["what it says", "shaky"], ["why kernels are normal", "untouched"]]);
});

test("a question asked while a Part before it is removed stays on its own Part", async () => {
  const app = await learnerWithQuestion();
  const edit = await edits(app);
  app.willAnswer([judged("right"), "Right. ", 5000, "And kernels?", ON_SECOND]);
  await app.send("Yes.");
  await seconds(1);
  await edit.remove("part-a");
  await app.replyEnds();
  await app.says("Always.", reply("right"));
  expect(await edit.states()).toEqual([["why kernels are normal", "passed"]]);
});

test("a Thread that moves to a Concept while that is edited goes by it as it was", async () => {
  const app = await learnerWithQuestion();
  const rings = await app.addConcept("Rings", [{ n: 200, printed: "200", text: "All about rings." }]);
  const edit = editor(app, rings);
  app.willAnswer([1000, finds({ concept: "Rings" })], [judged("other"), "So, ", 3000, "rings.", asks(2, "What is a ring for?")]);
  await app.send("Rings, please");
  await seconds(0.5);
  await edit.remove("Rings, one");
  await app.replyEnds();
  // The number that the reply gives for its question is by this list.
  expect(lastSent(app)).toMatch(/1\. one [^]*2\. two /);
  expect(await app.concept()).toMatchObject({ name: "Rings" });
  await app.says("For this.", reply("right"));
  expect(await edit.states()).toEqual([["two", "passed"]]);
});

test("an edited message goes back to before the answer, but not to a question on a removed Part", async () => {
  const app = await learnerWithQuestion();
  await app.says("No.", reply("wrong", ON_FIRST));
  const edit = await edits(app);
  await edit.remove("part-a");
  const message = (await app.read()).findLast(({ canEdit }) => canEdit)!._id;
  app.willAnswer(reply("right"));
  await app.learner.mutation(api.messages.edit, { message, text: "Yes." });
  await app.replyEnds();
  expect(lastSent(app)).toContain("No question is open.");
  expect((await edit.record()).removed).toMatchObject([{ results: [{ outcome: "miss", withdrawn: true }] }]);
  expect((await edit.record()).parts).toMatchObject([{ results: [] }]);
});

/** A Learner in a Review of two Concepts, with a question open on the first Part of A. */
async function learnerInReview() {
  const app = await learnerInThread();
  for (const [i, name] of ["A", "B"].entries()) {
    const n = 200 + i;
    const concept = await app.addConcept(name, [{ n, printed: `${n}`, text: `All about ${name}.` }]);
    await app.learner.mutation(api.learnerModel.correct, { concept, says: "i_know_this" });
    await seconds(1);
  }
  vi.setSystemTime(new Date("2027-05-01T12:00Z"));
  app.willAnswer(reply("other", asks(1, "What of A?")));
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: today() });
  await app.replyEnds();
  return Object.assign(app, {
    place: async () => (await app.learner.query(api.threads.get, { thread: app.thread })).review,
  });
}

test("a Review goes on to its next question when the Part it asks about is removed", async () => {
  const app = await learnerInReview();
  const edit = await edits(app);
  await edit.remove("A, one");
  await app.says("Because.", reply("right", asks(1, "What of B?")));
  expect(lastSent(app)).toContain("Concept: B.");
  expect(await app.concept()).toMatchObject({ name: "B" });
  expect(await app.place()).toEqual({ n: 2, of: 2, isDone: false });
  expect((await app.log()).filter(({ type }) => type === "result")).toEqual([]);

  await (await edits(app)).remove("B, one");
  await app.says("Because.", reply("other"));
  expect(await app.place()).toMatchObject({ isDone: true });
});

test("a reply that is disputed in a Review whose Part was removed is checked all the same", async () => {
  const app = await learnerInReview();
  await app.says("No.", reply("wrong", asks(1, "And here?")));
  const disputed = (await app.read()).at(-1)!._id;
  await (await edits(app)).remove("A, one");
  app.willAnswer([judged("pushback", { misjudged: true }), "You were right."]);
  await app.learner.mutation(api.flags.flag, { reply: disputed, reason: "judged_wrongly" });
  await app.replyEnds();
  expect(lastSent(app)).toContain("Concept: B.");
  expect(lastSent(app)).not.toContain("part 0");
  expect((await app.log()).some(({ type }) => (type as string) === "withdrawal")).toBe(true);
});

test("the share of Reviews passed isn't changed by a later edit", async () => {
  const app = await learnerWithQuestion();
  await masters(app);
  vi.setSystemTime(new Date("2027-01-09T12:00Z"));
  await app.says("Ask me", reply("other", ON_FIRST));
  await app.says("Yes.", reply("right"));
  const measures = () => app.learner.action(api.measures.get);
  const before = await measures();
  expect(before.firstReviews).toMatchObject({ count: 1, of: 1 });
  const edit = await edits(app);
  await edit.add("how to test it");
  await edit.remove("part-b");
  expect(await measures()).toEqual(before);
  await edit.undo();
  expect(await measures()).toEqual(before);
});
