// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { again, definition, editorOf, finds, group, ideal, learnerApp, must, parts, subgroup, twoParts, version, wordsOn } from "../tests/chapterBook";
import type { Reply } from "../tests/chapterBook";
import { asks, finds as lookedUp, judged } from "../tests/fakeModel";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// The waits between tries are long, so the tests skip them.
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const GOAL = "Quotient groups, and why normal subgroups matter.\nI know what a function is.";

const drafted = (id: string, name: string) => ({
  id,
  name,
  shows: `Can explain ${name}.`,
  parts: [`what ${name} are`, `why ${name} matter`],
});
const needs = (to: string, from: string, strength = "must") => ({ from, to, why: `${to} is built on ${from}.`, strength });

const MAP = {
  name: "Quotient groups",
  concepts: [drafted("c1", "Groups"), drafted("c2", "Cosets"), drafted("c3", "Quotients")],
  links: [needs("c2", "c1"), needs("c3", "c2"), needs("c3", "c1", "helps")],
};
const map = (over: object = {}): Reply => [JSON.stringify({ ...MAP, ...over })];

/** A Learner without a book, who starts from what they want to learn. */
function goalApp() {
  const app = learnerApp();
  const { learner } = app;
  return {
    ...app,
    begin: (goal = GOAL) => learner.mutation(api.goals.start, { goal }),
    card: (thread: Id<"threads">) => learner.query(api.goals.progress, { thread }),
    async reachesDraft(thread: Id<"threads">, state: string) {
      return (await app.until(() => this.card(thread), (card) => card?.state === state))!;
    },
    async started(reply = map(), goal = GOAL) {
      app.answerWith(reply);
      const begun = await this.begin(goal);
      await this.reachesDraft(begun.thread, "found");
      return begun;
    },
    thread: (thread: Id<"threads">) => learner.query(api.threads.get, { thread }),
    projectName: async () => (await learner.query(api.projects.list, {}))[0]!.name,
    names: async (project: Id<"projects">) => (await app.concepts(project)).map(({ name }) => name),
    /** Sends a message and waits for the whole reply. */
    async says(thread: Id<"threads">, text: string, ...replies: Reply[]) {
      app.answerWith(...replies);
      await learner.mutation(api.messages.send, { thread, text });
      await app.until(
        async () => (await learner.query(api.messages.list, { thread, paginationOpts: { numItems: 1, cursor: null } })).page[0]!,
        ({ role, status }) => role === "tutor" && status === "complete",
      );
    },
  };
}

test("from a goal to a first result: a Thread opens at once, its map is drafted with one request, and the first Concept is taught", async () => {
  const app = goalApp();
  const asked: string[] = [];
  app.answerWith((request) => {
    asked.push(request.messages[0]!.text);
    return [2000, JSON.stringify(MAP)];
  });

  const { project, thread } = await app.begin();

  expect(await app.card(thread)).toMatchObject({ state: "finding", goal: GOAL });
  expect(await app.projectName()).toBe("Quotient groups, and why normal subgroups matter.");
  expect(await app.reachesDraft(thread, "found")).toMatchObject({ added: 3, matched: 0 });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("I know what a function is.");
  expect(await app.projectName()).toBe("Quotient groups");
  expect(await app.names(project)).toEqual(["Groups", "Cosets", "Quotients"]);
  expect(await app.needs(project)).toEqual({ Groups: [], Cosets: ["Groups"], Quotients: ["Cosets"] });
  expect((await app.thread(thread)).offer?.name).toBe("Groups");

  await app.says(thread, "Go", [lookedUp({ concept: "Groups" })], [judged("other"), "What is a group?", asks(1, "What is a group?")]);
  await app.says(thread, "A set with an operation.", [judged("right"), "Yes."]);

  expect((await app.thread(thread)).concept).toMatchObject({ name: "Groups" });
  expect((await app.concepts(project))[0]).toMatchObject({ name: "Groups", status: "learning" });
});

test("while the map is drafted, the Learner can already write, and the reply doesn't wait for it", async () => {
  const app = goalApp();
  const script: Reply = ({ job }) => (job === "concept_map" ? [60_000, JSON.stringify(MAP)] : [judged("other"), "It is about groups."]);
  app.answerWith(script);
  const { thread } = await app.begin();

  await app.says(thread, "What is it about?", script);

  expect((await app.card(thread))?.state).toBe("finding");
  expect((await app.reachesDraft(thread, "found")).added).toBe(3);
});

test("if no model can answer, the goal is kept with the reason and the time, and the draft goes on by itself", async () => {
  const app = goalApp();
  const problem = { message: "Your Claude allowance is used up.", until: Date.now() + 60 * 60_000 };
  app.answerWith([problem], map());
  const { project, thread } = await app.begin();

  expect(await app.reachesDraft(thread, "waiting")).toMatchObject({ goal: GOAL, problem });
  expect((await app.learner.query(api.goals.get, { project })).goal).toBe(GOAL);

  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect((await app.reachesDraft(thread, "found")).added).toBe(3);
});

test("the Learner can have a draft that waits tried now", async () => {
  const app = goalApp();
  app.answerWith([{ message: "Your Claude allowance is used up.", until: Date.now() + 24 * 60 * 60_000 }], map());
  const { project, thread } = await app.begin();
  await app.reachesDraft(thread, "waiting");

  // What they have written in the settings since is for later.
  await app.learner.mutation(api.goals.save, { project, goal: "Rings" });

  await app.learner.mutation(api.goals.tryAgain, { thread });

  expect(await app.reachesDraft(thread, "found")).toMatchObject({ goal: GOAL, added: 3 });
  expect((await app.learner.query(api.goals.get, { project })).goal).toBe("Rings");
});

test("if no map can be made of the goal, the app says why, and drafts one for another goal in the same Thread", async () => {
  const app = goalApp();
  const why = "This names nothing that can be learned. Say which subject you mean.";
  const asked: string[] = [];
  app.answerWith([JSON.stringify({ no_map: why })], (request) => {
    asked.push(request.messages[0]!.text);
    return [JSON.stringify({ ...MAP, name: undefined })];
  });
  const { project, thread } = await app.begin("asdf");

  expect(await app.reachesDraft(thread, "not_found")).toMatchObject({ goal: "asdf", problem: { message: why } });
  expect(await app.names(project)).toEqual([]);

  await app.learner.mutation(api.goals.tryAgain, { thread, goal: "Cosets" });

  expect(await app.reachesDraft(thread, "found")).toMatchObject({ goal: "Cosets", added: 3 });
  expect(asked[0]).not.toContain("asdf");
  expect(await app.projectName()).toBe("Cosets");
  expect((await app.learner.query(api.threads.list, { project }))[0]!.title).toBe("Cosets");
});

test.each<[string, Reply]>([
  ["no JSON", ["I can't."]],
  ["a Concept without Parts", map({ concepts: [{ ...drafted("c1", "Groups"), parts: [] }] })],
  ["no Concepts", map({ concepts: [], links: [] })],
])("a draft with %s is asked for three times and no more", async (_, reply) => {
  const app = goalApp();
  app.answerWith(reply);

  const { project, thread } = await app.begin();

  expect((await app.reachesDraft(thread, "not_found")).problem?.message).toBe("The model's draft of a map made no sense.");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await app.names(project)).toEqual([]);
});

test("a Project that the Learner has named keeps its name when the map is there", async () => {
  const app = goalApp();
  app.answerWith([5000, JSON.stringify(MAP)]);
  const { project, thread } = await app.begin();

  await app.learner.mutation(api.projects.rename, { project, name: "Algebra" });
  await app.reachesDraft(thread, "found");

  expect(await app.projectName()).toBe("Algebra");
});

test.each([
  ["", "Write what you want to learn first."],
  ["  \n", "Write what you want to learn first."],
  ["a".repeat(2001), "This isn't saved. It has 2,001 characters. Use 2,000 or fewer."],
])("a goal of %j starts no Project", async (goal, message) => {
  const app = goalApp();

  await expect(app.begin(goal)).rejects.toMatchObject({ data: { message } });

  expect(await app.learner.query(api.projects.list, {})).toEqual([]);
});

test("a changed goal alone leaves the map as it is, and its Concepts are added when the Learner asks for them", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();
  const { goals } = api;
  const before = await app.concepts(project);

  await app.learner.mutation(goals.save, { project, goal: "Rings and ideals" });

  expect(await app.concepts(project)).toEqual(before);
  expect(await app.learner.query(goals.get, { project })).toEqual({ goal: "Rings and ideals", draft: undefined });

  const asked: string[] = [];
  app.answerWith((request) => {
    asked.push(request.messages[0]!.text);
    const links = [needs("c1", "m1"), needs("c2", "c1"), needs("m2", "m1")];
    return [JSON.stringify({ name: "Rings", matched: ["m1"], concepts: [drafted("c1", "Rings"), drafted("c2", "Ideals")], links })];
  });
  await app.learner.mutation(goals.addConcepts, { project });
  const { draft } = await app.until(() => app.learner.query(goals.get, { project }), ({ draft }) => draft?.state === "found");

  expect(draft).toMatchObject({ added: 2, matched: 1 });
  expect(asked[0]).toContain("Rings and ideals");
  expect(asked[0]).toContain("m1: Groups. Can explain Groups.");
  expect((await app.concepts(project)).slice(0, 2)).toMatchObject([{ name: "Groups" }, { name: "Cosets" }]);
  expect(await app.needs(project)).toEqual({ Groups: [], Cosets: ["Groups"], Quotients: ["Cosets"], Rings: ["Groups"], Ideals: ["Rings"] });
  // The Thread and the name are still those of the first goal.
  expect(await app.card(thread)).toMatchObject({ goal: GOAL, added: 3 });
  expect(await app.projectName()).toBe("Quotient groups");
});

test("a Project that began with a Source can be given a goal, whose Concepts join its map", async () => {
  const app = goalApp();
  const { project, groups } = await app.withBook();
  app.answerWith(finds([group, subgroup]), twoParts);
  await app.reaches(await app.start(groups), "found");
  expect(await app.learner.query(api.goals.get, { project })).toEqual({ goal: "", draft: undefined });

  await app.learner.mutation(api.goals.save, { project, goal: GOAL });
  app.answerWith([JSON.stringify({ matched: ["m1"], concepts: [drafted("c1", "Quotients")], links: [needs("c1", "m1")] })]);
  await app.learner.mutation(api.goals.addConcepts, { project });
  await app.until(() => app.learner.query(api.goals.get, { project }), ({ draft }) => draft?.state === "found");

  expect(await app.names(project)).toEqual(["Groups", "Subgroups", "Quotients"]);
  expect(await app.projectName()).toBe("Algebra");
});

test("a deleted Concept isn't drafted anew, and stays deleted", async () => {
  const app = goalApp();
  const { project } = await app.started();
  const [groups] = await app.concepts(project);
  await app.learner.mutation(api.conceptEdits.remove, { concept: groups!._id });

  app.answerWith([JSON.stringify({ matched: ["m1", "m2"], concepts: [], links: [] })]);
  await app.learner.mutation(api.goals.addConcepts, { project });
  const { draft } = await app.until(() => app.learner.query(api.goals.get, { project }), ({ draft }) => draft?.state === "found" && draft.added === 0);

  expect(draft).toMatchObject({ added: 0, matched: 1 });
  expect(await app.names(project)).toEqual(["Cosets", "Quotients"]);
});

test("a goal that is changed while its Concepts are drafted has them drafted for the new one", async () => {
  const app = goalApp();
  app.answerWith([60_000, JSON.stringify(MAP)]);
  const { project, thread } = await app.begin();
  await app.until(() => app.card(thread), (card) => card?.state === "finding");

  await app.learner.mutation(api.goals.save, { project, goal: "Rings" });
  app.answerWith([JSON.stringify({ name: "Rings", concepts: [drafted("c1", "Rings")], links: [] })]);
  await app.learner.mutation(api.goals.addConcepts, { project });

  expect(await app.reachesDraft(thread, "found")).toMatchObject({ goal: "Rings", added: 1 });
  expect(await app.names(project)).toEqual(["Rings"]);
});

test("another owner can neither see nor change a goal, or have a map drafted for it", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();
  const other = app.t.withIdentity({ subject: "other" });
  const { goals } = api;

  await expect(other.query(goals.get, { project })).rejects.toThrow("NO_PROJECT");
  await expect(other.mutation(goals.save, { project, goal: "Mine" })).rejects.toThrow("NO_PROJECT");
  await expect(other.mutation(goals.addConcepts, { project })).rejects.toThrow("NO_PROJECT");
  await expect(other.query(goals.progress, { thread })).rejects.toThrow("NO_THREAD");
  await expect(other.mutation(goals.tryAgain, { thread, goal: "Mine" })).rejects.toThrow("NO_THREAD");
  await expect(app.t.mutation(goals.start, { goal: GOAL })).rejects.toThrow("NOT_SIGNED_IN");
});

/** A reply that asks nothing. */
const PLAIN: Reply = [judged("other"), "Here."];

/** What the tutor is sent with a message, and with the system prompt that it always has. */
async function sentWith(app: ReturnType<typeof goalApp>, thread: Id<"threads">, text: string, ...replies: Reply[]) {
  const sent: string[] = [];
  const noted = (replies.length > 0 ? replies : [PLAIN]).map((reply): Reply => (request) => {
    sent.push(request.messages.at(-1)!.text);
    return typeof reply === "function" ? reply(request) : reply;
  });
  await app.says(thread, text, ...noted);
  return sent;
}

test("without a book, the tutor is told the goal and its Concepts once, and a search goes on to a reply", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();

  const [first] = await sentWith(app, thread, "Go");
  expect(first).toContain(GOAL);
  expect(first).toMatch(/Groups[^]*Cosets[^]*Quotients/);

  const asked = await sentWith(app, thread, "Is there more?", [lookedUp({ search: ["groups"] })], PLAIN);
  expect(asked).toHaveLength(2);
  expect(asked[0]).not.toContain(GOAL);
  expect((await app.learner.query(api.concepts.list, { project })).every(({ drafted }) => drafted)).toBe(true);
});

test("a Concept drafted for the goal comes up in a Review once it is mastered", async () => {
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
  const app = goalApp();
  const { project } = await app.started();
  const [groups] = await app.concepts(project);
  await app.learner.mutation(api.learnerModel.correct, { concept: groups!._id, says: "i_know_this" });
  vi.setSystemTime(new Date("2027-04-01T12:00Z"));

  const review = await app.learner.mutation(api.reviews.begin, { project, today: Date.now() / 86_400_000 - 0.5 });

  await app.until(() => app.thread(review), ({ concept }) => concept?.name === "Groups");
  expect((await app.thread(review)).review).toMatchObject({ n: 1, of: 1 });
});

test("a Source added afterwards joins the map: a match gets the Chapter's pages and keeps its name, Parts, answers and status", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();
  await app.says(thread, "Go", [lookedUp({ concept: "Groups" })], [judged("other"), "What is a group?", asks(1, "What is a group?")]);
  await app.says(thread, "A set with an operation.", [judged("right"), "Yes."]);
  const before = (await app.concepts(project))[0]!;

  const { rings } = await app.addBook(project);
  // The Threads know of the book before any Chapter is started.
  const [listed] = await sentWith(app, thread, "Now?");
  expect(listed).toContain("Another");

  app.answerWith(finds([ideal], [{ ...must("Groups", "c2") }], [], { matched: [again("Groups", 5)] }), parts(["one", "two"]));
  const chapterThread = await app.start(rings);
  expect(await app.reaches(chapterThread, "found")).toMatchObject({ added: 1, matched: 1 });

  const after = await app.concepts(project);
  expect(after.map(({ name }) => name)).toEqual(["Groups", "Cosets", "Quotients", "Ideals"]);
  expect(after[0]).toMatchObject({ _id: before._id, status: "learning", parts: before.parts, drafted: true, alsoIn: [rings] });
  expect(after[0]!.chapter).toBeUndefined();
  const record = await app.learner.query(api.learnerModel.get, { concept: before._id });
  expect(record.parts[0]!.results).toHaveLength(1);

  // From the next message, the Thread under way has the Chapter's pages, and can cite them.
  const reply: Reply = [judged("other"), `It says so [p. 5 "${wordsOn(5)}"].`];
  const [pages] = await sentWith(app, thread, "Go on.", reply);
  expect(pages).toContain('<page n="5"');
  const { page } = await app.learner.query(api.messages.list, { thread, paginationOpts: { numItems: 1, cursor: null } });
  expect(page[0]!.citations).toMatchObject([{ page: 5, found: true }]);
});

test("a Concept drafted for the goal stays when the Source goes that a Chapter matched to it, though the Learner never touched it", async () => {
  const app = goalApp();
  const { project } = await app.started();
  const { source, rings } = await app.addBook(project);
  app.answerWith(finds([ideal], [], [], { matched: [again("Groups", 5)] }), parts(["one", "two"]));
  await app.reaches(await app.start(rings), "found");

  const { learner } = app;
  await learner.mutation(api.sources.remove, { source });

  expect(await app.names(project)).toEqual(["Groups", "Cosets", "Quotients"]);
  expect((await app.concepts(project))[0]).toMatchObject({ alsoIn: [] });
});

test("a Source that was removed before it could be read changes nothing for the tutor", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();
  await sentWith(app, thread, "Go");
  const file = await app.t.run((ctx) => ctx.storage.store(new Blob(["no PDF"])));
  const source = await app.learner.mutation(api.sources.add, { project, file, fileName: "Broken.pdf" });
  await app.until(() => app.learner.query(api.sources.list, { project }), ([one]) => one?.status === "failed");

  await app.learner.mutation(api.sources.remove, { source });

  // The goal comes again only with a list that has changed.
  expect((await sentWith(app, thread, "And now?"))[0]).not.toContain(GOAL);
});

test("a drafted Concept is still offered when a Chapter that the Learner hasn't started teaches it too", async () => {
  const app = goalApp();
  const { project, thread } = await app.started();
  const { source } = await app.addBook(project);
  app.answerWith(({ messages }) => {
    const { text } = messages[0]!;
    const reply = text.startsWith("Split each") ? parts(["one", "two"]) : finds([], [], [], { matched: text.includes("p5w11") ? [again("Groups", 5)] : [] });
    return typeof reply === "function" ? reply({ messages } as never) : reply;
  });
  await app.learner.mutation(api.wholeBook.findConcepts, { source });
  await app.until(() => app.concepts(project), ([groups]) => groups!.alsoIn.length > 0);

  expect((await app.thread(thread)).offer?.name).toBe("Groups");
});

test("a later draft's Concept that an earlier one needs is listed before it", async () => {
  const app = goalApp();
  const { project } = await app.started();
  app.answerWith([JSON.stringify({ matched: ["m1"], concepts: [drafted("c1", "Sets")], links: [needs("m1", "c1")] })]);

  await app.learner.mutation(api.goals.addConcepts, { project });
  await app.until(() => app.names(project), (names) => names.length === 4);

  expect(await app.names(project)).toEqual(["Sets", "Groups", "Cosets", "Quotients"]);
});

test("a Chapter that isn't the same as a drafted Concept gets its own version, until that is undone", async () => {
  const app = goalApp();
  const { project } = await app.started();
  const { rings } = await app.addBook(project);
  app.answerWith(finds([], [], [], { matched: [again("Groups", 5), again("Cosets", 7)] }));
  await app.reaches(await app.start(rings), "found");
  const [groups] = await app.concepts(project);
  const { unmatchStep } = api;
  expect(await app.learner.query(unmatchStep.chapters, { concept: groups!._id })).toMatchObject([{ _id: rings, isMatch: true }]);

  app.answerWith(version("Other groups"));
  await app.learner.action(unmatchStep.notTheSame, { concept: groups!._id, chapter: rings });

  expect(await app.names(project)).toEqual(["Groups", "Cosets", "Quotients", "Other groups"]);
  // The links that were drafted say nothing of the Chapter.
  expect(await app.needs(project)).toMatchObject({ Cosets: ["Groups"], "Other groups": [] });

  await (await editorOf(app, project, "Groups")).undo();
  expect((await app.concepts(project)).map(({ name, alsoIn }) => [name, alsoIn])).toEqual([["Groups", [rings]], ["Cosets", [rings]], ["Quotients", []]]);
});

test("a map is drafted before a Chapter's Concepts are looked for, and never at the same time", async () => {
  const app = goalApp();
  const { project, groups, rings } = await app.withBook();
  await app.learner.mutation(api.goals.save, { project, goal: GOAL });
  const order: string[] = [];
  app.answerWith((request) => {
    const { text } = request.messages[0]!;
    if (text.includes("<learner_goal>")) {
      order.push("goal");
      return [JSON.stringify({ matched: [], ...MAP, concepts: [drafted("c1", "Quotients")], links: [] })];
    }
    const isParts = text.startsWith("Split each");
    if (!isParts) order.push(text.includes("p5w11") ? "rings" : "groups");
    const reply = isParts ? parts(["one", "two"]) : finds([text.includes("p5w11") ? definition : group]);
    return [2000, ...(typeof reply === "function" ? reply(request) : reply)];
  });

  await app.start(groups);
  const last = await app.start(rings);
  await app.learner.mutation(api.goals.addConcepts, { project });
  await app.reaches(last, "found");

  expect(order).toEqual(["groups", "goal", "rings"]);
  expect(await app.names(project)).toEqual(["Groups", "Rings", "Quotients"]);
});

test("while a draft waits for a model, a Chapter that can be done isn't held up", async () => {
  const app = goalApp();
  app.answerWith([{ message: "Your Claude allowance is used up.", until: Date.now() + 24 * 60 * 60_000 }]);
  const { project, thread } = await app.begin();
  await app.reachesDraft(thread, "waiting");
  const { groups } = await app.addBook(project);

  app.answerWith(finds([group]), parts(["one", "two"]));
  await app.reaches(await app.start(groups), "found");

  expect((await app.card(thread))?.state).toBe("waiting");
  expect(await app.names(project)).toEqual(["Groups"]);
});

test("a deleted Project takes its draft with it", async () => {
  const app = goalApp();
  app.answerWith([60_000, JSON.stringify(MAP)]);
  const { project, thread } = await app.begin();
  await app.until(() => app.card(thread), (card) => card?.state === "finding");

  await app.learner.mutation(api.projects.remove, { project });
  await vi.advanceTimersByTimeAsync(5 * 60_000);

  const left = await app.t.run(async ({ db }) => [...(await db.query("jobs").collect()), ...(await db.query("concepts").collect()), ...(await db.query("threads").collect())]);
  expect(left).toEqual([]);
});
