// The Learner's edits of what a Concept needs. The rules for loops are tested in loops.test.ts.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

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
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;

/** A Project with the Concepts A to D besides the one being taught, and what the Learner does with their links. */
function editor(app: App, ids: Record<string, Id<"concepts">>) {
  const { learner, project, t } = app;
  const idOf = (name: string) => ids[name]!;
  const nameOf = (id: Id<"concepts">) => Object.keys(ids).find((name) => ids[name] === id)!;
  const record = (name: string) => learner.query(api.learnerModel.get, { concept: idOf(name) });
  const does = async (edit: Promise<unknown>) => {
    await edit;
    await seconds(1);
  };
  const list = () => learner.query(api.concepts.list, { project });
  return {
    idOf,
    record,
    list,
    /** The app's own links, oldest first. "A B" says that A needs B. */
    async linked(...links: string[]) {
      for (const link of links) {
        const [concept, prerequisite] = link.split(" ").map(idOf);
        await t.run((ctx) =>
          ctx.db.insert("links", {
            owner: "learner",
            project,
            concept: concept!,
            prerequisite: { concept: prerequisite! },
            reason: "Built on it.",
            quote: "words",
            addedBy: "app",
          }),
        );
        await seconds(1);
      }
    },
    add: (name: string, needed: string) =>
      does(learner.mutation(api.conceptEdits.addPrerequisite, { concept: idOf(name), prerequisite: idOf(needed) })),
    remove: (name: string, needed: string) =>
      does(
        learner.mutation(api.conceptEdits.removePrerequisite, { concept: idOf(name), prerequisite: { concept: idOf(needed) } }),
      ),
    removeIdea: (name: string, prerequisite: { idea: string; section: string }) =>
      does(learner.mutation(api.conceptEdits.removePrerequisite, { concept: idOf(name), prerequisite })),
    async undo(name: string) {
      await does(learner.mutation(api.conceptEdits.undo, { concept: idOf(name), edit: (await record(name)).lastEdit!._id }));
    },
    /** Every link on the map, in alphabetical order. */
    links: async () =>
      (await list()).flatMap(({ _id, needs }) => needs.map((one) => `${nameOf(_id)} ${nameOf(one)}`)).toSorted(),
    /** What the app says that it dropped for the last change of a Concept. */
    dropped: async (name: string) =>
      (await record(name)).dropped.map(({ concept, prerequisite }) => `${nameOf(concept)} ${nameOf(prerequisite)}`),
  };
}

async function withConcepts(app: App) {
  const ids: Record<string, Id<"concepts">> = { Taught: (await app.concept())._id };
  for (const [i, name] of ["A", "B", "C", "D"].entries()) {
    const n = 200 + i;
    ids[name] = await app.addConcept(name, [{ n, printed: `${n}`, text: `All about ${name}.` }]);
  }
  return editor(app, ids);
}
type Map = Awaited<ReturnType<typeof withConcepts>>;
const learnerWithMap = async () => await withConcepts(await learnerInThread());

test("a Prerequisite that is added or removed shows on both Concepts, and each can be undone", async () => {
  const map = await learnerWithMap();
  await map.linked("A B");
  await map.add("A", "C");
  const find = async (name: string) => (await map.list()).find((one) => one._id === map.idOf(name))!;
  expect((await find("A")).needs).toEqual([map.idOf("B"), map.idOf("C")]);
  expect((await find("C")).leadsTo).toEqual([map.idOf("A")]);

  await map.remove("A", "B");
  expect(await map.links()).toEqual(["A C"]);
  expect((await map.record("A")).lastEdit?.change).toMatchObject({ does: "unlink", prerequisite: { concept: map.idOf("B") } });
  await map.undo("A");
  expect(await map.links()).toEqual(["A B", "A C"]);
  await map.undo("A");
  expect(await map.links()).toEqual(["A B"]);
  expect((await map.record("A")).lastEdit).toBeUndefined();
});

test("links and Parts are undone in one row, and a link leaves the record as it is", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app);
  await app.says("Yes.", [judged("right"), "Right.", asks(2, "Is a kernel normal?")]);
  const { lastEdit: _, ...before } = await map.record("Taught");
  await map.add("Taught", "A");
  expect(await map.record("Taught")).toMatchObject(before);
  await app.learner.mutation(api.conceptEdits.rename, { concept: map.idOf("Taught"), name: "Renamed" });
  await seconds(1);
  await map.undo("Taught");
  expect(await map.links()).toEqual(["Taught A"]);
  await map.undo("Taught");
  expect(await map.links()).toEqual([]);
  expect((await app.log()).map(({ type }) => type as string)).toEqual(["result", "edit", "edit", "undo", "undo"]);
});

test("the next Concept follows at once", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app);
  await app.says("Yes.", [judged("right"), "Right.", asks(2, "Are kernels normal?")]);
  await app.says("Always.", [judged("right"), "Right.", asks(1, "And here?")]);
  await map.add("A", "B");
  await map.add("B", "C");
  await map.remove("B", "C");
  await app.says("Yes.", [judged("right"), "Right."]);
  // Without the links, it would be A.
  expect(lastSent(app)).toMatch(/^right: .*mastered.*"B"/m);
});

test("the offer to go back to a Prerequisite follows at once", async () => {
  const app = await learnerWithQuestion();
  const map = await withConcepts(app);
  /** What the tutor is told for a third miss in a row, before which this edit is made. */
  const onThirdMiss = async (edit: () => Promise<unknown>) => {
    await app.says("No.", [judged("wrong"), "Not so.", asks(1, "Which cosets?")]);
    await app.says("None.", [judged("wrong"), "Not so.", asks(1, "How many cosets?")]);
    await edit();
    await app.says("Six.", [judged("wrong"), "It is so.", asks(1, "And here?")]);
    return /^wrong: .*$/m.exec(lastSent(app))![0];
  };
  expect(await onThirdMiss(() => map.add("Taught", "B"))).toMatch(/Explain the full answer.*"B".*go back/);
  expect(await onThirdMiss(() => map.remove("Taught", "B"))).toMatch(/Explain the full answer(?!.*go back)/);
});

test("a link that closes a loop has the app drop its newest link in it, and undoing brings that back", async () => {
  const map = await learnerWithMap();
  await map.linked("B C", "C A", "D A");
  await map.add("A", "B");
  expect(await map.links()).toEqual(["A B", "B C", "D A"]);
  expect(await map.dropped("A")).toEqual(["C A"]);

  await map.undo("A");
  expect(await map.links()).toEqual(["B C", "C A", "D A"]);
  expect(await map.dropped("A")).toEqual([]);
});

test("a loop of the Learner's own links is refused and shown, with nothing saved", async () => {
  const map = await learnerWithMap();
  await map.add("B", "C");
  await map.add("C", "A");
  // This one goes through links of the app, which could be dropped.
  await map.linked("B D", "D A");
  await expect(map.add("A", "B")).rejects.toMatchObject({
    data: {
      code: "LOOP",
      message:
        "Not saved, because your own links would go round in a circle: “A” needs “B”, which needs “C”, which needs “A”. Remove one of them first.",
    },
  });
  expect(await map.links()).toEqual(["B C", "B D", "C A", "D A"]);
  expect((await map.record("A")).lastEdit).toBeUndefined();
});

test("every loop that a link closes is dealt with", async () => {
  const map = await learnerWithMap();
  await map.linked("B C", "C A", "B D", "D A");
  await map.add("A", "B");
  expect(await map.links()).toEqual(["A B", "B C", "B D"]);
  expect(await map.dropped("A")).toEqual(["C A", "D A"]);
  await map.undo("A");
  expect(await map.links()).toEqual(["B C", "B D", "C A", "D A"]);
});

test("undoing a removal goes by the same rules as adding", async () => {
  const map = await learnerWithMap();
  await map.linked("A B", "B C");
  await map.remove("A", "B");
  await map.add("C", "A");
  await map.undo("A");
  expect(await map.links()).toEqual(["A B", "C A"]);
  expect(await map.dropped("A")).toEqual(["B C"]);

  // The app's own stays away if only the Learner's stand against it. So earlier edits can still be undone.
  await map.remove("A", "B");
  await map.add("B", "A");
  await map.undo("A");
  expect(await map.links()).toEqual(["B A", "B C", "C A"]);
  expect(await map.dropped("A")).toEqual(["A B"]);
});

test("undoing the removal of the Learner's own link is refused if their later ones close a loop with it", async () => {
  const map = await learnerWithMap();
  await map.add("A", "B");
  await map.remove("A", "B");
  await map.add("B", "A");
  await expect(map.undo("A")).rejects.toThrow("LOOP");
  expect(await map.links()).toEqual(["B A"]);
  // It can be undone once there is room.
  await map.remove("B", "A");
  await map.undo("A");
  expect(await map.links()).toEqual(["A B"]);
});

test.each<[string, string[], ((map: Map) => Promise<void>)[], string[]]>([
  ["the one that was dropped was added by hand", ["B C", "C A"], [(map) => map.add("A", "B"), (map) => map.add("C", "A")], ["A", "C"]],
  ["another edit stood against it", ["A D", "B C", "C A"], [(map) => map.add("A", "B"), (map) => map.add("D", "C")], ["A", "D"]],
  ["an undo dropped it", ["A B", "B C"], [(map) => map.remove("A", "B"), (map) => map.add("C", "A")], ["A", "C"]],
])("once every edit is undone, the map is as it was, also if %s", async (_, links, edits, undos) => {
  const map = await learnerWithMap();
  await map.linked(...links);
  for (const edit of edits) await edit(map);
  for (const name of undos) await map.undo(name);
  expect(await map.links()).toEqual(links);
});

test("a dropped link is back once the Learner removes the one that it closed a loop with", async () => {
  const map = await learnerWithMap();
  await map.linked("B C", "C A");
  await map.add("A", "B");
  await map.remove("A", "B");
  expect(await map.links()).toEqual(["B C", "C A"]);
  await map.undo("A");
  expect(await map.links()).toEqual(["A B", "B C"]);
  expect(await map.dropped("A")).toEqual(["C A"]);
});

test("a dropped link stays away if it would close a loop with a later one, and that is said", async () => {
  const map = await learnerWithMap();
  await map.linked("B C", "C A");
  await map.add("A", "B");
  // Nothing is dropped for this one, because "C A" is gone.
  await map.add("D", "C");
  await map.linked("A D");
  await map.undo("A");
  expect(await map.links()).toEqual(["B C", "C A", "D C"]);
  expect(await map.dropped("A")).toEqual(["A D"]);

});

test("a dropped link stays away if only the Learner's stand against it", async () => {
  const map = await learnerWithMap();
  await map.linked("C A");
  await map.add("A", "B");
  await map.add("A", "C");
  await map.add("B", "C");
  await map.undo("A");
  expect(await map.links()).toEqual(["A B", "B C"]);
  expect(await map.dropped("A")).toEqual(["C A"]);
});

test("a dropped link that the Learner added and removed since doesn't come back", async () => {
  const map = await learnerWithMap();
  await map.linked("B C", "C A");
  await map.add("A", "B");
  await map.remove("B", "C");
  await map.add("C", "A");
  await map.remove("C", "A");
  await map.undo("A");
  expect(await map.links()).toEqual([]);
});

test("a Concept can't need itself, one of another Project, or what it needs already", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app);
  await expect(map.add("A", "A")).rejects.toThrow("A concept can't need itself.");
  await map.linked("A B");
  await map.add("A", "B");
  expect((await map.record("A")).lastEdit).toBeUndefined();
  await expect(map.remove("A", "C")).rejects.toThrow("NO_LINK");

  const elsewhere = await app.t.run(async (ctx) => {
    const { _id, _creationTime, ...concept } = (await ctx.db.get(map.idOf("B")))!;
    const project = await ctx.db.insert("projects", { owner: "learner", name: "Other" });
    return await ctx.db.insert("concepts", { ...concept, project });
  });
  const add = (who: typeof app.learner, prerequisite: Id<"concepts">) =>
    who.mutation(api.conceptEdits.addPrerequisite, { concept: map.idOf("A"), prerequisite });
  await expect(add(app.learner, elsewhere)).rejects.toThrow("OTHER_PROJECT");
  await expect(add(app.t.withIdentity({ subject: "other" }), map.idOf("C"))).rejects.toThrow("NO_CONCEPT");
});
