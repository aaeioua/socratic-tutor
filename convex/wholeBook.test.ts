// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fakeFetch, sizeOf } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest } from "./model";
import schema from "./schema";

// Reading a PDF takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// Four Chapters of two pages, then the index. All have maths but page 4, and page 10 is a picture without text.
const TITLES = ["Groups", "Rings", "Fields", "Modules"];
const PAGES = 10;
const textOn = (n: number) => numberedWords(40, `p${n}w`);
function book() {
  const pages = Array.from({ length: PAGES }, (_, i) => {
    if (i + 1 === 10) return [];
    return [...prose(textOn(i + 1)), ...(i + 1 === 4 ? [] : [{ text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }])];
  });
  const outline = [...TITLES, "Index"].map((title, i) => ({ level: 1, title, page: i * 2 }));
  // The width of its picture tells the fake which page it is.
  return makePdf(pages, { scan: [9], widths: Object.fromEntries(pages.map((_, i) => [i, 601 + i])), outline });
}
const contents = JSON.stringify({ entries: [0, 1, 2, 3, 4].map((n) => ({ n, kind: n === 4 ? "index" : "chapter" })) });

const isReading = ({ job }: ModelRequest) => job === "reading";
const pageIn = (request: ModelRequest) =>
  Math.round((sizeOf(request.messages[0]!.images![0]!.base64).width * 72) / 150) - 600;
const readWell = (n: number) => `${textOn(n).join(" ")} $$x^2 + y^2 = z^2$$`;

/** The Chapter that a request shows the pages of, by its title. */
function chapterIn(request: ModelRequest) {
  const n = /<page n="(\d+)">/.exec(request.messages[0]!.text)?.[1];
  return n && TITLES[(Number(n) - 1) / 2];
}
/** One new Concept, named after the Chapter, or the one on the map that has this name. */
const ideaOf = (title: string, matches?: string) => (request: ModelRequest) => {
  const about = { section: "none", pages: [TITLES.indexOf(title) * 2 + 1], quote: "words that aren't there" };
  const id = matches && new RegExp(`^(m\\d+): ${matches}`, "m").exec(request.messages[0]!.text)?.[1];
  const concepts = id ? [] : [{ id: "c1", name: `The idea of ${title}`, shows: "Can explain it.", ...about }];
  return JSON.stringify({ matched: id ? [{ id, ...about }] : [], concepts, links: [], earlier: [], relied_on: [] });
};
const parts = JSON.stringify({ concepts: [{ id: "c1", parts: ["what it is", "why it holds"] }] });

function learnerApp() {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  /** The Chapters and pages that the model was asked for, in that order. */
  const asked: { chapters: string[]; pages: number[] } = { chapters: [], pages: [] };
  const app = {
    t,
    learner,
    asked,
    /** Says how the model answers for a Chapter or a page. Each Chapter takes a minute, and each page ten seconds. */
    answerWith({
      chapter = (title, request) => [MINUTE, ideaOf(title)(request)],
      page = (n) => [10_000, readWell(n)],
    }: { chapter?: (title: string, request: ModelRequest) => Step[]; page?: (n: number) => Step[] } = {}) {
      const scriptFor = (request: ModelRequest) => {
        if (isReading(request)) {
          asked.pages.push(pageIn(request));
          return page(pageIn(request));
        }
        const title = chapterIn(request);
        if (title) {
          asked.chapters.push(title);
          return chapter(title, request);
        }
        return [request.messages[0]!.text.includes("c1: ") ? parts : contents];
      };
      vi.stubGlobal("fetch", vi.fn(fakeFetch(scriptFor)));
    },
    async until<Value>(what: () => Promise<Value>, isSo: (value: Value) => boolean) {
      for (let waited = 0; waited < 4000; waited++) {
        const value = await what();
        if (isSo(value)) return value;
        await vi.advanceTimersByTimeAsync(500);
        await new Promise((resolve) => void realTimeout(resolve, 1));
      }
      throw new Error(`It is still ${JSON.stringify(await what())}.`);
    },
    /** Lets some time pass, with enough real time for pages to be drawn. */
    async wait(time: number) {
      for (let i = 0; i < 20; i++) {
        await vi.advanceTimersByTimeAsync(time / 20);
        await new Promise((resolve) => void realTimeout(resolve, 10));
      }
    },
    async addBook(project?: Id<"projects">, pdf = book()) {
      const file = await t.run((ctx) => ctx.storage.store(new Blob([pdf])));
      const fileName = "Algebra.pdf";
      const added = project
        ? { project, source: await learner.mutation(api.sources.add, { project, file, fileName }) }
        : await learner.mutation(api.projects.create, { file, fileName });
      const { chapters } = await app.until(
        () => learner.query(api.chapters.list, { source: added.source }),
        ({ state }) => state === "found",
      );
      const idOf = (title: string) => chapters.find((chapter) => chapter.title === title)!._id;
      return { ...added, idOf };
    },
    get: (source: Id<"sources">) => learner.query(api.wholeBook.get, { source }),
    findConcepts: (source: Id<"sources">) => learner.mutation(api.wholeBook.findConcepts, { source }),
    stop: (source: Id<"sources">, what: "pages" | "chapters") => learner.mutation(api.wholeBook.stop, { source, what }),
    /** Counts the pages, as the question before the button does, and says how many are left. */
    async count(source: Id<"sources">) {
      await learner.mutation(api.wholeBook.countPages, { source });
      return (await app.until(() => app.get(source), ({ pages }) => pages.left !== undefined)).pages.left;
    },
    readPages: (source: Id<"sources">) => learner.mutation(api.wholeBook.readPages, { source }),
    start: (chapter: Id<"chapters">) => learner.mutation(api.chapters.start, { chapter }),
    /** Goes on until so many Chapters have been asked about. */
    reaches: (count: number) => app.until(async () => asked.chapters.length, (length) => length === count),
    /** Goes on until the button has nothing in hand. */
    ends: (source: Id<"sources">, what: "pages" | "chapters") =>
      app.until(() => app.get(source), (all) => all[what].progress === null),
    names: async (project: Id<"projects">) => (await learner.query(api.concepts.list, { project })).map(({ name }) => name),
    threads: (project: Id<"projects">) => learner.query(api.threads.list, { project }),
    /** The pages of the file on which a search finds a word. */
    search: (project: Id<"projects">, word: string) =>
      t.run(async (ctx) => {
        const found = await ctx.db
          .query("passages")
          .withSearchIndex("search", (q) => q.search("text", word).eq("project", project))
          .collect();
        return found.map(({ page }) => page);
      }),
    /** Ends everything that is running, as a restart does. */
    restart: () =>
      t.run(async (ctx) => {
        for (const { _id, state } of await ctx.db.system.query("_scheduled_functions").collect()) {
          if (state.kind === "inProgress") await ctx.scheduler.cancel(_id);
        }
      }),
  };
  app.answerWith();
  return app;
}
const byNumber = (a: number, b: number) => a - b;
const ideas = (...titles: string[]) => titles.map((title) => `The idea of ${title}`);

describe("finding every Chapter's Concepts", () => {
  test("goes through the book in its order, and neither opens a Thread nor has pages read", async () => {
    const app = learnerApp();
    const { project, source } = await app.addBook();
    expect((await app.get(source)).chapters).toEqual({ left: 4, progress: null, failed: [] });

    await app.findConcepts(source);
    // Pressing twice does nothing twice.
    await app.findConcepts(source);
    await app.reaches(3);
    expect((await app.get(source)).chapters).toMatchObject({ left: 0, progress: { done: 2, of: 4, canStop: true } });
    await app.ends(source, "chapters");

    expect(app.asked).toEqual({ chapters: TITLES, pages: [] });
    expect(await app.names(project)).toEqual(ideas(...TITLES));
    expect(await app.threads(project)).toEqual([]);
    const { chapters } = await app.learner.query(api.chapters.list, { source });
    expect(chapters.every(({ isStarted }) => !isStarted)).toBe(true);
    expect((await app.get(source)).chapters.left).toBe(0);
  });

  test("a Chapter found so opens its Thread at once with a first Concept, and then has its pages read", async () => {
    const app = learnerApp();
    const { source, idOf } = await app.addBook();
    await app.findConcepts(source);
    await app.ends(source, "chapters");

    const thread = await app.start(idOf("Rings"));

    expect(await app.learner.query(api.threads.get, { thread })).toMatchObject({ offer: { name: "The idea of Rings" } });
    expect(await app.learner.query(api.concepts.progress, { thread })).toMatchObject({ state: "found", added: 1 });
    const { chapters } = await app.learner.query(api.chapters.list, { source });
    expect(chapters.filter(({ isStarted }) => isStarted).map(({ title }) => title)).toEqual(["Rings"]);
    await app.until(async () => app.asked.pages, (pages) => pages.length > 0);
    await app.wait(MINUTE);
    expect(app.asked.pages).toEqual([3]);
    expect(app.asked.chapters).toHaveLength(4);
  });

  test("a stop drops what hasn't begun, and the button then does only what is left", async () => {
    const app = learnerApp();
    const { project, source, idOf } = await app.addBook();
    await app.findConcepts(source);
    await app.reaches(2);
    const thread = await app.start(idOf("Modules"));

    await app.stop(source, "chapters");
    expect((await app.get(source)).chapters).toMatchObject({ left: 1, progress: { done: 1, of: 2, canStop: false } });
    await app.until(() => app.learner.query(api.concepts.progress, { thread }), (one) => one?.state === "found");

    // The one in progress is kept, and so is the one that the Learner started.
    expect(app.asked.chapters).toEqual(["Groups", "Rings", "Modules"]);
    expect(await app.names(project)).toEqual(ideas("Groups", "Rings", "Modules"));
    expect((await app.get(source)).chapters).toMatchObject({ left: 1, progress: null });

    await app.findConcepts(source);
    expect((await app.get(source)).chapters.progress).toMatchObject({ done: 0, of: 1 });
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", "Rings", "Modules", "Fields"]);
  });

  test("Chapters that the Learner starts meanwhile go first, in the order they were started", async () => {
    const app = learnerApp();
    const { source, idOf } = await app.addBook();
    await app.findConcepts(source);
    await app.reaches(1);
    await app.start(idOf("Modules"));
    await vi.advanceTimersByTimeAsync(1000);
    await app.start(idOf("Fields"));
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", "Modules", "Fields", "Rings"]);
  });

  test("one that fails is shown with its reason, the others go on, and the button tries it again", async () => {
    const app = learnerApp();
    const { source, idOf } = await app.addBook();
    app.answerWith({ chapter: (title, request) => [title === "Rings" ? "I found none." : ideaOf(title)(request)] });
    await app.findConcepts(source);
    const { chapters } = await app.ends(source, "chapters");

    expect(app.asked.chapters).toEqual(["Groups", "Rings", "Rings", "Rings", "Fields", "Modules"]);
    const problem = { message: "The model's list of concepts made no sense." };
    expect(chapters).toMatchObject({ left: 1, failed: [{ _id: idOf("Rings"), title: "Rings", problem }] });

    app.answerWith();
    await app.findConcepts(source);
    expect((await app.get(source)).chapters.failed).toEqual([]);
    expect((await app.ends(source, "chapters")).chapters).toEqual({ left: 0, progress: null, failed: [] });
  });

  test("goes on after a restart, and still shows how far it is", async () => {
    const app = learnerApp();
    const { project, source } = await app.addBook();
    await app.findConcepts(source);
    await app.reaches(2);
    await app.restart();
    expect((await app.get(source)).chapters.progress).toMatchObject({ done: 1, of: 4 });
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", "Rings", "Rings", "Fields", "Modules"]);
    expect(await app.names(project)).toEqual(ideas(...TITLES));
  });

  test("with the allowance used up, it waits as a whole, says so, and goes on when it returns", async () => {
    const app = learnerApp();
    const { source } = await app.addBook();
    const problem = { message: "The allowance is used up.", until: Date.now() + HOUR };
    app.answerWith({ chapter: () => [problem] });
    await app.findConcepts(source);
    await app.until(() => app.get(source), ({ chapters }) => chapters.progress?.problem !== undefined);
    await app.wait(30 * MINUTE);
    expect((await app.get(source)).chapters.progress).toEqual({ done: 0, of: 4, canStop: true, problem, waitsForModelOf: "concept_map" });
    expect(app.asked.chapters).toEqual(["Groups"]);

    app.answerWith();
    await app.wait(31 * MINUTE);
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", ...TITLES]);
  });

  test("with the allowance nearly used up, what is done is kept and the rest waits, but not what the Learner starts", async () => {
    const app = learnerApp();
    const { project, source, idOf } = await app.addBook();
    const nearLimit = { message: "The allowance is nearly used up.", until: Date.now() + HOUR };
    app.answerWith({ chapter: (title, request) => [ideaOf(title)(request), { model: "fake-1", nearLimit }] });
    const answer = fetch;
    // The Parts are asked for last, so that reply says it.
    vi.stubGlobal("fetch", async (...[url, init]: Parameters<typeof fetch>) => {
      const request = JSON.parse((init?.body as string | undefined) ?? "{}") as ModelRequest;
      const isParts = request.messages?.[0]?.text.includes("c1: ");
      return isParts ? await fakeFetch(() => [parts, { model: "fake-1", nearLimit }])(url, init) : await answer(url, init);
    });
    await app.findConcepts(source);
    await app.until(() => app.get(source), ({ chapters }) => chapters.progress?.problem !== undefined);
    await app.wait(MINUTE);
    expect(app.asked.chapters).toEqual(["Groups"]);
    expect(await app.names(project)).toEqual(ideas("Groups"));

    await app.start(idOf("Modules"));
    await app.wait(MINUTE);
    expect(app.asked.chapters).toEqual(["Groups", "Modules"]);
    expect((await app.get(source)).chapters.progress).toMatchObject({ done: 1, of: 3, problem: nearLimit });

    app.answerWith();
    await app.wait(HOUR);
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", "Modules", "Rings", "Fields"]);
  });

  test("with the allowance nearly used up, a Chapter whose reply made no sense waits too", async () => {
    const app = learnerApp();
    const { source } = await app.addBook();
    const nearLimit = { message: "The allowance is nearly used up.", until: Date.now() + HOUR };
    app.answerWith({ chapter: () => ["I found none.", { model: "fake-1", nearLimit }] });
    await app.findConcepts(source);
    await app.until(() => app.get(source), ({ chapters }) => chapters.progress?.problem !== undefined);
    await app.wait(30 * MINUTE);
    expect((await app.get(source)).chapters.progress).toMatchObject({ done: 0, of: 4, problem: nearLimit });
    expect(app.asked.chapters).toEqual(["Groups"]);

    app.answerWith();
    await app.wait(31 * MINUTE);
    await app.ends(source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", ...TITLES]);
  });

  test("a stop while it waits is a stop for good, and another book goes on waiting", async () => {
    const app = learnerApp();
    const { project, source } = await app.addBook();
    const other = await app.addBook(project);
    const problem = { message: "The allowance is used up.", until: Date.now() + HOUR };
    app.answerWith({ chapter: () => [problem] });
    await app.findConcepts(source);
    await app.findConcepts(other.source);
    await app.until(() => app.get(source), ({ chapters }) => chapters.progress?.problem !== undefined);

    await app.stop(source, "chapters");
    await app.wait(MINUTE);
    expect((await app.get(source)).chapters).toEqual({ left: 4, progress: null, failed: [] });
    expect((await app.get(other.source)).chapters.progress).toMatchObject({ of: 4, problem });
    expect(app.asked.chapters).toEqual(["Groups"]);
    app.answerWith();
    await app.wait(HOUR);
    await app.ends(other.source, "chapters");
    expect(app.asked.chapters).toEqual(["Groups", ...TITLES]);
  });

  test("a Concept goes on being taught from the book that the Learner started, until they start the other", async () => {
    const app = learnerApp();
    const { project, source, idOf } = await app.addBook();
    const thread = await app.start(idOf("Groups"));
    await app.until(() => app.learner.query(api.concepts.progress, { thread }), (one) => one?.state === "found");
    const other = await app.addBook(project);
    app.answerWith({ chapter: (title, request) => [ideaOf(title, title === "Groups" ? "The idea of Groups" : undefined)(request)] });
    await app.findConcepts(other.source);
    await app.ends(other.source, "chapters");

    const [concept] = await app.learner.query(api.concepts.list, { project });
    const usedNow = async () => {
      const sources = await app.learner.query(api.taughtFrom.get, { concept: concept!._id });
      return sources.filter(({ isUsed }) => isUsed).map(({ _id }) => _id);
    };
    expect(await usedNow()).toEqual([source]);
    await app.start(other.idOf("Groups"));
    expect(await usedNow()).toEqual([other.source]);
  });
});

describe("reading every page", () => {
  test("counts first, then reads the pages that need it, and the index stays out of searches", async () => {
    const app = learnerApp();
    const { project, source } = await app.addBook();
    expect((await app.get(source)).pages).toEqual({ progress: null });
    await expect(app.readPages(source)).rejects.toMatchObject({ data: { code: "NOT_COUNTED" } });

    expect(await app.count(source)).toBe(9);
    expect(app.asked.pages).toEqual([]);
    await app.readPages(source);
    await app.readPages(source);
    expect((await app.get(source)).pages).toMatchObject({ left: 0, progress: { done: 0, of: 9, canStop: true } });
    // It isn't what the started Chapters have read.
    expect((await app.learner.query(api.pages.reading, { source })).progress).toBeNull();
    expect((await app.ends(source, "pages")).pages.left).toBe(0);

    expect(app.asked.pages.toSorted(byNumber)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10]);
    expect(app.asked.chapters).toEqual([]);
    for (const n of [8, 9, 10]) {
      expect(await app.learner.query(api.pages.text, { source, n })).toMatchObject({ text: readWell(n), state: "read" });
    }
    expect(await app.search(project, "p8w12")).toEqual([8]);
    expect(await app.search(project, "p9w12")).toEqual([]);
    expect(await app.search(project, "p10w12")).toEqual([]);
  });

  test("a contents list that is a picture stays out of searches, and a foreword that is one doesn't", async () => {
    const app = learnerApp();
    const pages = Array.from({ length: 7 }, (_, i) => (i < 2 ? [] : prose(textOn(i + 1))));
    const outline = [...TITLES, "Index"].map((title, i) => ({ level: 1, title, page: i + 2 }));
    const widths = Object.fromEntries(pages.map((_, i) => [i, 601 + i]));
    const { project, source } = await app.addBook(undefined, makePdf(pages, { scan: [0, 1], widths, outline }));
    const listed = `What is in this book, and where to begin\n\nGroups 3\n\nRings 4\n\nFields 5\n\nModules 6`;
    app.answerWith({ page: (n) => [n === 1 ? listed : "This foreword says why Groups come first in this book, and why Rings on page 4 need them."] });
    expect(await app.count(source)).toBe(2);
    await app.readPages(source);
    await app.ends(source, "pages");

    expect(await app.learner.query(api.pages.text, { source, n: 1 })).toMatchObject({ text: listed, state: "read" });
    expect(await app.search(project, "Modules")).toEqual([]);
    expect(await app.search(project, "foreword")).toEqual([2]);
  });

  test("a stop keeps what is in progress and what a started Chapter needs, and the button then reads the rest", async () => {
    const app = learnerApp();
    const { source, idOf } = await app.addBook();
    app.answerWith({ page: (n) => [2 * MINUTE, readWell(n)] });
    await app.count(source);
    await app.readPages(source);
    await app.until(async () => app.asked.pages, (pages) => pages.length === 5);
    await app.start(idOf("Modules"));
    // Its pages count for the Chapter now.
    await app.until(() => app.get(source), ({ pages }) => pages.progress?.of === 7);

    await app.stop(source, "pages");
    expect((await app.get(source)).pages).toMatchObject({ left: 2, progress: { done: 0, of: 5, canStop: false } });
    expect((await app.learner.query(api.pages.reading, { source })).progress).toMatchObject({ read: 0, of: 2 });
    await app.ends(source, "pages");
    await app.until(() => app.learner.query(api.pages.reading, { source }), ({ progress }) => progress === null);
    expect(app.asked.pages.toSorted(byNumber)).toEqual([1, 2, 3, 5, 6, 7, 8]);

    app.answerWith();
    await app.readPages(source);
    await app.ends(source, "pages");
    expect(app.asked.pages.toSorted(byNumber)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10]);
  });

  test("a Chapter that the Learner starts has its pages read before the rest of the book", async () => {
    const app = learnerApp();
    const { source, idOf } = await app.addBook();
    app.answerWith({ page: (n) => [MINUTE, readWell(n)] });
    await app.count(source);
    await app.readPages(source);
    await app.until(async () => app.asked.pages, (pages) => pages.length === 5);
    await app.start(idOf("Modules"));
    await app.ends(source, "pages");
    expect(app.asked.pages.slice(5, 7).toSorted(byNumber)).toEqual([7, 8]);
  });

  test("goes on after a restart", async () => {
    const app = learnerApp();
    const { source } = await app.addBook();
    app.answerWith({ page: (n) => [MINUTE, readWell(n)] });
    await app.count(source);
    await app.readPages(source);
    await app.until(async () => app.asked.pages, (pages) => pages.length === 5);
    await app.restart();
    expect((await app.get(source)).pages.progress).toMatchObject({ done: 0, of: 9 });
    await app.ends(source, "pages");
    expect(new Set(app.asked.pages).size).toBe(9);
  });

  test("waits while the allowance is nearly used up, and a stop then ends it", async () => {
    const app = learnerApp();
    const { source } = await app.addBook();
    const nearLimit = { message: "The allowance is nearly used up.", until: Date.now() + HOUR };
    app.answerWith({ page: (n) => [readWell(n), { model: "fake-1", nearLimit }] });
    await app.count(source);
    await app.readPages(source);
    await app.until(() => app.get(source), ({ pages }) => pages.progress?.problem !== undefined);
    await app.wait(10 * MINUTE);
    const { progress } = (await app.get(source)).pages;
    expect(progress).toMatchObject({ of: 9, canStop: true, problem: nearLimit });
    const read = app.asked.pages.length;
    expect(read).toBeLessThan(9);

    await app.stop(source, "pages");
    await app.wait(2 * HOUR);
    expect(app.asked.pages).toHaveLength(read);
    expect((await app.get(source)).pages).toMatchObject({ left: 9 - read, progress: null });
  });
});

test("another owner can neither see nor press the buttons", async () => {
  const app = learnerApp();
  const { source } = await app.addBook();
  const other = app.t.withIdentity({ subject: "other" });
  const refused = { data: { code: "NO_SOURCE" } };
  await expect(other.query(api.wholeBook.get, { source })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.wholeBook.countPages, { source })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.wholeBook.readPages, { source })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.wholeBook.findConcepts, { source })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.wholeBook.stop, { source, what: "pages" })).rejects.toMatchObject(refused);
});
