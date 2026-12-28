// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, OPENING, PAGES, seconds } from "../tests/learnerInThread";
import { makePdf, prose } from "../tests/pdf";
import { api, internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import type { Kind } from "./policy";
import { dayIn } from "./reviewDates";
import schema from "./schema";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// Reading a PDF takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

const owner = "learner";
const reply = (kind: Kind, text = "The reply.", asked = ""): Step[] => [judged(kind), text, asked];
type App = Awaited<ReturnType<typeof learnerInThread>>;
type Source = Id<"sources">;
type Concept = Id<"concepts">;

const RINGS = [{ n: 7, printed: "7", text: "A ring has two operations." }];
const FIELDS = [{ n: 9, printed: "9", text: "A field is a ring where division works." }];

const remove = (app: App, source: Source = app.source) => app.learner.mutation(api.sources.remove, { source });
const settled = (app: App) => app.t.finishAllScheduledFunctions(vi.runAllTimers);
const listed = async (app: App) => await app.learner.query(api.concepts.list, { project: app.project });
const names = async (app: App) => (await listed(app)).map(({ name }) => name);
const quotesOf = (app: App, concept: Concept) => app.t.run(async ({ db }) => (await db.get(concept))!.quotes);
const lastSent = (app: App) => app.requests.at(-1)!.messages.at(-1)!.text;
const goesWith = (app: App) => app.learner.query(api.sources.goesWith, { source: app.source });

/** Has a Chapter of another Source teach a Concept too, as if it had been matched to it. */
async function alsoTaught(app: App, concept: Concept, by: Concept) {
  await app.t.run(async ({ db }) => {
    const { quotes } = (await db.get(concept))!;
    const [quote] = (await db.get(by))!.quotes;
    await db.patch(concept, { quotes: [...quotes, quote!], taughtFrom: quote!.source });
  });
}

/** Every place that still has one of these IDs in it, as "table.field". */
async function placesWith(app: App, ids: string[]) {
  const found = new Set<string>();
  await app.t.run(async ({ db }) => {
    for (const table of Object.keys(schema.tables) as TableNames[]) {
      for (const row of await db.query(table).collect()) {
        for (const [field, value] of Object.entries(row)) {
          if (ids.some((id) => JSON.stringify(value)?.includes(JSON.stringify(id).slice(1, -1)))) found.add(`${table}.${field}`);
        }
      }
    }
  });
  return [...found].toSorted();
}

test("nothing of a removed Source is left in any table but what is meant to stay", async () => {
  const app = await learnerInThread();
  const other = await app.addSource("Rings");
  const untouched = await app.addConcept("Coset", FIELDS);
  const rings = await app.addConcept("Ring", RINGS, other);
  await app.says("Hi", OPENING);
  await app.says("Yes.", [judged("right"), 'Right [S1 p. 126 "its cosets agree"].']);
  const stays = (await app.concept())._id;
  const { chapter, file } = await app.t.run(async ({ db }) => {
    const owned = { owner, project: app.project, source: app.source };
    const { chapter } = (await db.get(untouched))!.quotes[0]!;
    await db.insert("positions", { owner, source: app.source, page: 138, items: [] });
    const waiting = { task: { kind: "find_concepts", chapter } as const, status: "waiting", attempts: 0 } as const;
    await db.insert("jobs", { ...owned, ...waiting });
    const link = { owner, project: app.project, reason: "", quote: "", addedBy: "app" } as const;
    await db.insert("links", { ...link, concept: rings, prerequisite: { chapter, section: "1", idea: "A set" } });
    await db.insert("links", { ...link, concept: rings, prerequisite: { concept: untouched }, gone: "dropped" });
    await db.insert("links", { ...link, concept: rings, prerequisite: { concept: stays }, givenBy: chapter });
    return { chapter, file: (await db.get(app.source))!.file };
  });
  const chapters = await app.t.run(async ({ db }) => (await db.query("chapters").collect()).filter(({ source }) => source === app.source));
  const before = await placesWith(app, [other]);

  await remove(app);
  await settled(app);

  const ids = [app.source, file, untouched, chapter, ...chapters.map(({ _id }) => _id)];
  // A link still says which Chapter gave it, so that "Not the same" doesn't take it for another's.
  expect(await placesWith(app, ids)).toEqual(["links.givenBy", "messages.citations", "messages.given"]);
  expect(await app.t.run(({ db }) => db.system.get(file))).toBeNull();
  expect(await placesWith(app, [other])).toEqual(before);
  expect(await names(app)).toEqual(["Ring", "Normal subgroup"]);
});

test("the Learner is told how many Concepts go, and those that they touched or that another Source teaches stay", async () => {
  const app = await learnerInThread();
  const { learner } = app;
  const other = await app.addSource("Rings");
  const page = (n: number) => [{ n, printed: `${n}`, text: `Page ${n}.` }];
  const [corrected, renamed, needed, taughtTwice] = [
    await app.addConcept("Corrected", page(20)),
    await app.addConcept("To rename", page(21)),
    await app.addConcept("Needed", page(22)),
    await app.addConcept("Taught twice", page(23)),
  ];
  await app.addConcept("Untouched", page(24));
  const ring = await app.addConcept("Ring", RINGS, other);
  await alsoTaught(app, taughtTwice, ring);
  await app.says("Hi", OPENING);
  await app.says("No.", reply("wrong"));
  await learner.mutation(api.learnerModel.correct, { concept: corrected, says: "i_know_this" });
  await learner.mutation(api.conceptEdits.rename, { concept: renamed, name: "Renamed" });
  await learner.mutation(api.conceptEdits.addPrerequisite, { concept: ring, prerequisite: needed });

  expect(await goesWith(app)).toEqual({ going: 1, staying: 5 });
  await remove(app);

  expect((await names(app)).toSorted()).toEqual(["Corrected", "Needed", "Normal subgroup", "Renamed", "Ring", "Taught twice"]);
  const map = await listed(app);
  // They are listed after those that a book still teaches.
  expect(map.map(({ chapter }) => chapter !== undefined)).toEqual([true, true, false, false, false, false]);
  expect(map.find(({ name }) => name === "Ring")!.needs).toEqual([needed]);
  expect((await learner.query(api.learnerModel.get, { concept: corrected })).status).toBe("mastered");
});

test("only the owner can remove a Source, or see what goes with it", async () => {
  const app = await learnerInThread();
  const other = app.t.withIdentity({ subject: "other" });
  const { source } = app;
  const refused = { data: { code: "NO_SOURCE" } };
  await expect(other.mutation(api.sources.remove, { source })).rejects.toMatchObject(refused);
  await expect(other.query(api.sources.goesWith, { source })).rejects.toMatchObject(refused);
  await expect(app.t.mutation(api.sources.remove, { source })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  await remove(app);
  await expect(remove(app)).rejects.toMatchObject(refused);
});

test("a Concept that another Source has too is taught from that one, from the next message on, with its question still open", async () => {
  const app = await learnerInThread();
  const concept = (await app.concept())._id;
  const other = await app.addSource("Rings");
  await alsoTaught(app, concept, await app.addConcept("Ring", RINGS, other));
  await app.learner.mutation(api.taughtFrom.choose, { concept, source: app.source });
  await seconds(1);
  await app.says("Hi", OPENING);
  expect(lastSent(app)).toContain(PAGES[0]!.text);

  await seconds(1);
  await remove(app);
  await seconds(1);

  expect(await app.isAsking()).toBe(true);
  await app.says("Yes.", reply("right"));
  expect(lastSent(app)).toContain(RINGS[0]!.text);
  expect(await app.outcomes()).toEqual([["right", "pass"]]);
  await app.says("Go on.", reply("other"));
  expect(lastSent(app)).not.toContain(RINGS[0]!.text);
});

test("a Thread whose Concept was taught from the other Source anyway doesn't get its pages again", async () => {
  const app = await learnerInThread();
  const concept = (await app.concept())._id;
  await alsoTaught(app, concept, await app.addConcept("Ring", RINGS, await app.addSource("Rings")));
  await app.says("Hi", OPENING);
  expect(lastSent(app)).toContain(RINGS[0]!.text);
  await seconds(1);
  await remove(app);
  await seconds(1);
  await app.says("Yes.", reply("right"));
  expect(lastSent(app)).not.toContain(RINGS[0]!.text);
});

test("a Concept that has no Source left is looked for in the others, then taught from general knowledge", async () => {
  const app = await learnerInThread();
  const other = await app.addSource("Rings");
  await app.addConcept("Ring", RINGS, other);
  await app.says("Hi", OPENING);
  await app.says("Yes.", reply("right"));
  await seconds(1);
  await remove(app);
  await seconds(1);

  await app.says("Go on.", [finds({ search: ["ring operations"] })], reply("other", 'Look [S2 p. 7 "A ring has two operations"].'));

  const sent = app.requests.at(-2)!.messages.at(-1)!.text;
  expect(sent).toContain('There are no pages on "Normal subgroup" any more');
  expect(sent).toContain('"Not from your book:"');
  expect(sent).toContain('The contents of S2, "Rings"');
  expect(sent).toContain("The Learner has removed S1");
  expect(sent).not.toContain("Judson");
  expect(lastSent(app)).toContain('<passage source="S2" page="7">');
  expect((await app.read()).at(-1)!.citations).toMatchObject([{ source: other, page: 7, found: true }]);
  // It is told once.
  await app.says("And?", reply("other"));
  expect(lastSent(app)).not.toContain("There are no pages");
  expect(lastSent(app)).not.toContain("has removed");
});

test("a Concept without a Source still comes up in a Review", async () => {
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
  const app = await learnerInThread();
  await app.learner.mutation(api.learnerModel.correct, { concept: (await app.concept())._id, says: "i_know_this" });
  await remove(app);
  await settled(app);
  vi.setSystemTime(new Date("2027-05-01T12:00Z"));
  const today = dayIn("UTC")(Date.now());
  expect(await app.learner.query(api.reviews.offer, { project: app.project, today })).toEqual({ count: 1 });

  app.willAnswer(reply("other", "What is N?", asks(1, "What is N?")));
  app.thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today });
  await app.replyEnds();
  await app.says("It is normal.", reply("right"));

  expect(app.requests[0]!.messages.at(-1)!.text).toContain("There is no other book to look anything up in.");
  expect((await app.outcomes()).at(-1)).toEqual(["right", "pass"]);
});

test("a Thread whose Concept is gone goes on without one, and what is answered to its question logs nothing", async () => {
  const app = await learnerInThread();
  await app.addConcept("Ring", RINGS, await app.addSource("Rings"));
  await app.says("Hi", OPENING);
  await remove(app);
  await settled(app);

  const opened = await app.learner.query(api.threads.get, { thread: app.thread });
  expect(opened).toMatchObject({ isAsking: false });
  expect(opened.concept).toBeFalsy();
  expect(await app.learner.query(api.concepts.progress, { thread: app.thread })).toBeNull();
  await app.says("Yes.", reply("right"));
  expect(await app.log()).toEqual([]);
  // It can go on to another one.
  await app.says("Rings, then.", [finds({ concept: "Ring" })], reply("other", "A ring?", asks(1, "What is a ring?")));
  expect((await app.concept()).name).toBe("Ring");
  await app.says("Two operations.", reply("right"));
  expect(await app.outcomes()).toEqual([["right", "pass"]]);
});

test("an answer that is being judged when its Concept goes logs nothing, and leaves no question open", async () => {
  const app = await learnerInThread();
  await app.says("Hi", OPENING);
  app.willAnswer([judged("right"), "Right. ", 5000, "And why?", asks(2, "Why?")]);
  await app.send("Yes.");
  await seconds(1);
  await remove(app);
  await app.replyEnds();
  await settled(app);

  expect(await app.log()).toEqual([]);
  expect(await app.isAsking()).toBe(false);
  expect((await app.read()).at(-1)).toMatchObject({ status: "complete" });
  // Editing the last message goes back to before it, when the Concept was there.
  app.willAnswer(reply("other"));
  await app.learner.mutation(api.messages.edit, { message: (await app.read()).at(-2)!._id, text: "No." });
  await app.replyEnds();
  expect(await app.log()).toEqual([]);
});

test("a question on the next Concept isn't taken for one on this one if that next one goes meanwhile", async () => {
  const app = await learnerInThread({ lead: "tutor" });
  const other = await app.addSource("Rings");
  const ring = await app.addConcept("Ring", RINGS, other);
  app.thread = await app.learner.mutation(api.threads.workOn, { concept: ring });
  await app.says("Hi", reply("other", "What is a ring?", asks(1, "What is a ring?")));
  await app.learner.mutation(api.threads.setLead, { thread: app.thread, lead: "tutor" });
  // The next one is the last that it takes to master it.
  for (const part of [2, 1]) await app.says("So.", reply("right", "And this?", asks(part, `Question ${part}?`)));
  app.willAnswer([judged("right"), "Right. ", 5000, "Is N normal?", asks(1, "Is N normal in G?")]);
  await app.send("Because.");
  await seconds(1);
  expect(lastSent(app)).toContain("The Concept that comes next");
  await remove(app);
  await app.replyEnds();

  expect((await app.concept()).name).toBe("Ring");
  expect(await app.isAsking()).toBe(false);
  expect(await app.statuses()).toEqual([["Ring", "mastered"]]);
});

test("a Citation to a removed Source keeps its sentence, and the tutor can't find or cite the Source any more", async () => {
  const app = await learnerInThread();
  await app.addPages(FIELDS);
  await app.addPages(RINGS, await app.addSource("Rings"));
  await app.says("Hi", reply("other", 'It is so [S1 p. 126 "its cosets agree"].'));
  await remove(app);

  // Its pages are still there, because they are cleared in steps after this.
  await app.says(
    "Go on.",
    [finds({ search: ["field division ring"] })],
    [finds({ pages: ["S1 p. 9"] })],
    reply("other", 'As before [S1 p. 126 "A subgroup is normal if its cosets agree"].'),
  );

  const [found, page] = app.requests.slice(-2).map(({ messages }) => messages.at(-1)!.text);
  expect(found).toContain(RINGS[0]!.text);
  expect(found).not.toContain(FIELDS[0]!.text);
  expect(page).toContain("There is no page S1 p. 9.");
  const [, first, , last] = await app.read();
  expect(first!.citations).toMatchObject([{ source: app.source, sentence: "It is so" }]);
  expect(last!.citations ?? []).toEqual([]);
});

test("the tags of the other Sources mean the same after one is removed, and a new Source gets none that was used", async () => {
  const app = await learnerInThread({ withConcept: false });
  const [second, third] = [await app.addSource("Second"), await app.addSource("Third")];
  await app.addPages([{ n: 1, printed: "1", text: "The second book." }], second);
  await app.addPages([{ n: 1, printed: "1", text: "The third book." }], third);
  await app.says("Hi", reply("other"));
  expect(lastSent(app)).toMatch(/S1, "Judson".*S2, "Second".*S3, "Third"/s);

  await remove(app, second);
  const fourth = await app.addSource("Fourth");
  await app.says("Go on.", [finds({ pages: ["S3 p. 1"] })], reply("other", 'So [S3 p. 1 "The third book"].'));

  expect(app.requests.at(-2)!.messages.at(-1)!.text).toMatch(/S1, "Judson".*S3, "Third".*S4, "Fourth".*removed S2 /s);
  expect(lastSent(app)).toContain('<page source="S3" n="1">\nThe third book.');
  expect((await app.read()).at(-1)!.citations).toMatchObject([{ source: third }]);

  // Also when only one is left, and when that was the last one.
  await remove(app, third);
  await remove(app, fourth);
  await app.says("And now?", reply("other"));
  expect(lastSent(app)).toMatch(/S1, "Judson".*removed S2, S3, S4 /s);
});

test("a Project whose last Source is removed goes on, and a new Source can teach what is left", async () => {
  const app = await learnerInThread();
  const { learner, project } = app;
  const concept = (await app.concept())._id;
  await app.says("Hi", OPENING);
  await app.says("Yes.", reply("right"));
  await seconds(1);
  await remove(app);
  await settled(app);
  expect(await learner.query(api.sources.list, { project })).toEqual([]);
  expect(await names(app)).toEqual(["Normal subgroup"]);
  await app.says("Go on.", reply("other"));
  expect(lastSent(app)).toContain("There are no pages");

  const source = await app.addSource("Rings");
  await app.addPages(RINGS, source);
  await seconds(1);
  // Its Chapter is matched to the Concept.
  const job = await app.t.run(async ({ db }) => {
    const about = { n: 0, title: "Rings", kind: "chapter", firstPage: 7, lastPage: 7, first: "7", last: "7" } as const;
    const chapter = await db.insert("chapters", { owner, source, ...about, conceptsFound: false });
    return await db.insert("jobs", { owner, project, source, task: { kind: "find_concepts", chapter }, status: "running", attempts: 1 });
  });
  const matched = [{ concept, words: "two operations", page: 7, pages: [7] }];
  const rest = { concepts: [], links: [], earlier: [], reliedOn: [] };
  await app.t.mutation(internal.foundConcepts.finish, { job, attempt: 1, matched, ...rest });
  await seconds(1);

  await app.says("Go on.", reply("other", 'See [S2 p. 7 "A ring has two operations"].'));
  expect(lastSent(app)).toContain(RINGS[0]!.text);
  expect((await app.read()).at(-1)!.citations).toMatchObject([{ source, page: 7 }]);
  const file = await app.t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
  await learner.mutation(api.sources.add, { project, file, fileName: "Fields.pdf" });
  expect((await learner.query(api.sources.list, { project })).map(({ name }) => name)).toEqual(["Rings", "Fields"]);
});

test("a merge and a split are undone after a Source is removed, with what is left of the pages", async () => {
  const app = await learnerInThread();
  const { learner } = app;
  const normal = (await app.concept())._id;
  const ring = await app.addConcept("Ring", RINGS, await app.addSource("Rings"));
  await learner.mutation(api.conceptEdits.merge, { concept: normal, other: ring, pairs: [] });
  await seconds(1);
  await remove(app);
  await settled(app);
  await app.says("Hi", reply("other"));
  expect(lastSent(app)).toContain(RINGS[0]!.text);
  expect(lastSent(app)).not.toContain(PAGES[0]!.text);
  const undo = async (concept: Concept) => {
    const { lastEdit } = await learner.query(api.learnerModel.get, { concept });
    await seconds(1);
    await learner.mutation(api.conceptEdits.undo, { concept, edit: lastEdit!._id });
    await seconds(1);
  };

  await undo(normal);
  expect((await names(app)).toSorted()).toEqual(["Normal subgroup", "Ring"]);
  await app.says("Go on.", reply("other"));
  expect(lastSent(app)).toContain("There are no pages");

  const half = await learner.mutation(api.conceptEdits.split, { concept: normal, moved: ["part-b"], name: "Kernel" });
  await undo(normal);
  expect(await quotesOf(app, half)).toEqual([]);
  expect((await names(app)).toSorted()).toEqual(["Normal subgroup", "Ring"]);
});

test.each(["the old Concept's", "the matched Chapter's"])("\"Not the same\" can be undone after %s Source is removed", async (which) => {
  const app = await learnerInThread();
  const { learner } = app;
  const concept = (await app.concept())._id;
  const other = await app.addSource("Rings");
  await alsoTaught(app, concept, await app.addConcept("Ring", RINGS, other));
  const { chapter } = (await quotesOf(app, concept))[1]!;
  app.willAnswer([JSON.stringify({ name: "Other", shows: "Can explain it.", parts: ["three", "four"] })]);
  await learner.action(api.unmatchStep.notTheSame, { concept, chapter });
  const isOld = which === "the old Concept's";
  await remove(app, isOld ? app.source : other);
  await settled(app);
  expect(await names(app)).toContain("Other");

  const { lastEdit } = await learner.query(api.learnerModel.get, { concept });
  await learner.mutation(api.conceptEdits.undo, { concept, edit: lastEdit!._id });

  expect(await names(app)).not.toContain("Other");
  expect((await quotesOf(app, concept)).map(({ source }) => source)).toEqual([isOld ? other : app.source]);
  await app.says("Hi", reply("other"));
  expect(lastSent(app)).toContain((isOld ? RINGS : PAGES)[0]!.text);
  // With only one left, there is no match to undo.
  const chapters = await learner.query(api.unmatchStep.chapters, { concept });
  expect(chapters.filter(({ isMatch }) => isMatch)).toEqual([]);
});

async function until(isSo: () => boolean) {
  for (let waited = 0; !isSo(); waited++) {
    if (waited === 2000) throw new Error("It didn't happen.");
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => void realTimeout(resolve, 1));
  }
}

/** Starts a Chapter of one page, for which the model finds the Concepts when its turn comes. */
async function starts(app: App, source: Source) {
  const chapter = await app.t.run(async ({ db }) => {
    const about = { n: 5, title: "Ideals", kind: "chapter", firstPage: 1, lastPage: 1, first: "1", last: "1" } as const;
    return await db.insert("chapters", { owner, source, ...about, conceptsFound: false });
  });
  await app.t.run(async (ctx) => {
    const file = await ctx.storage.store(new Blob([makePdf([prose(["An", "ideal", "takes", "in", "products."])])]));
    await ctx.db.patch(source, { file, pageCount: 1 });
  });
  await app.learner.mutation(api.chapters.start, { chapter });
  return chapter;
}

test("the work for a removed Source is broken off, and that of the others goes on", async () => {
  const app = await learnerInThread();
  const other = await app.addSource("Rings");
  await app.addPages([{ n: 1, printed: "1", text: "A ring has two operations." }], other);
  await app.addPages([{ n: 1, printed: "1", text: "An ideal takes in products." }]);
  // Neither gets done. The second one waits for its turn.
  app.willAnswer([3_600_000], [3_600_000]);
  await starts(app, app.source);
  await starts(app, other);
  await until(() => app.requests.length === 1);
  const { signal } = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST")![1]!;

  await remove(app);
  await until(() => signal!.aborted && app.requests.length === 2);

  expect(app.requests[1]!.messages[0]!.text).toContain("A ring has two operations.");
  const jobs = await app.t.run(({ db }) => db.query("jobs").collect());
  expect(new Set(jobs.map(({ source }) => source))).toEqual(new Set([other]));
});

test("a Chapter of another Source is looked at anew if a Concept that it may be matched to goes", async () => {
  const app = await learnerInThread();
  const other = await app.addSource("Rings");
  await app.addPages([{ n: 1, printed: "1", text: "A ring has two operations." }], other);
  app.willAnswer([3_600_000], [3_600_000]);
  const chapter = await starts(app, other);
  await until(() => app.requests.length === 1);
  const [first] = app.requests;
  expect(first!.messages[0]!.text).toContain("Normal subgroup");

  await remove(app);
  await until(() => app.requests.length === 2);

  expect(app.requests[1]!.messages[0]!.text).not.toContain("Normal subgroup");
  const threads = await app.learner.query(api.chapters.list, { source: other });
  const { thread } = threads.chapters.find(({ _id }) => _id === chapter)!;
  expect(await app.learner.query(api.concepts.progress, { thread: thread! })).toMatchObject({ state: "finding" });
});

/** Everything of the text of a book that is saved, by table. */
const textLeft = (app: App) =>
  app.t.run(async ({ db }) => {
    const tables = ["pages", "positions", "passages", "jobs"] as const;
    return await Promise.all(tables.map(async (table) => (await db.query(table).collect()).filter(({ source }) => source === app.source).length));
  });

/** Gives the Source as many records as a large book has. */
async function enlarge(app: App) {
  const long = "x".repeat(400_000);
  for (let page = 200; page < 240; page++) {
    await app.t.run(async ({ db }) => {
      const items = [{ text: long, x: 0, y: 0, width: 1, height: 1 }];
      await db.insert("positions", { owner, source: app.source, page, items });
      for (let n = 0; n < 40; n++) {
        await db.insert("passages", { owner, project: app.project, source: app.source, page, n, text: "A group." });
      }
    });
  }
}

test("a large Source is removed within the limits of Convex, and a restart partway doesn't leave any of it", async () => {
  const app = await learnerInThread({ transactionLimits: true });
  await enlarge(app);
  await remove(app);
  // Nothing of it can be opened from here on.
  expect(await app.learner.query(api.sources.list, { project: app.project })).toEqual([]);
  await expect(app.learner.query(api.pages.text, { source: app.source, n: 138 })).rejects.toMatchObject({ data: { code: "NO_SOURCE" } });
  await vi.advanceTimersToNextTimerAsync();
  await vi.advanceTimersToNextTimerAsync();
  await vi.advanceTimersToNextTimerAsync();

  // A restart loses the next step, and the app makes the appointments again.
  await app.t.action(internal.carryOn.halt, {});
  await settled(app);
  expect(Math.max(...(await textLeft(app)))).toBeGreaterThan(0);
  await app.t.mutation(internal.carryOn.start, {});
  await settled(app);

  expect(await textLeft(app)).toEqual([0, 0, 0, 0]);
});
