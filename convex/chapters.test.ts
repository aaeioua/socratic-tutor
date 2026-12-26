// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import type { PdfPage } from "../tests/pdf";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { Access, ModelRequest } from "./model";
import schema from "./schema";

// Reading a PDF takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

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

type Script = Step[] | ((request: ModelRequest) => Step[]);

function learnerApp(script: Script, access: Access = null) {
  const answerWith = (script: Script, access: Access = null) => {
    const scriptFor = typeof script === "function" ? script : () => script;
    vi.stubGlobal("fetch", vi.fn(fakeFetch(scriptFor, access)));
  };
  answerWith(script, access);
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });

  return {
    t,
    learner,
    answerWith,
    async add(pdf: Uint8Array<ArrayBuffer>, fileName = "Algebra.pdf") {
      const file = await t.run((ctx) => ctx.storage.store(new Blob([pdf])));
      return await learner.mutation(api.projects.create, { file, fileName });
    },
    chapters: (source: Id<"sources">) => learner.query(api.chapters.list, { source }),
    /** Goes on until the search for the Chapters has got this far. */
    async until(source: Id<"sources">, state: string) {
      for (let waited = 0; waited < 4000; waited++) {
        const found = await this.chapters(source);
        if (found.state === state) return found;
        await vi.advanceTimersByTimeAsync(250);
        await new Promise((resolve) => void realTimeout(resolve, 1));
      }
      throw new Error(`It is still ${(await this.chapters(source)).state}.`);
    },
    /** Each Chapter and other part as "kind: title, first to last printed page". */
    async listed(source: Id<"sources">) {
      const { chapters } = await this.chapters(source);
      return chapters.map(({ kind, title, first, last }) => `${kind}: ${title}, ${first} to ${last}`);
    },
    /** The pages of the file on which a search finds a word. */
    async search(project: Id<"projects">, word: string) {
      const found = await t.run((ctx) =>
        ctx.db
          .query("passages")
          .withSearchIndex("search", (q) => q.search("text", word).eq("project", project))
          .collect(),
      );
      return [...new Set(found.map(({ page }) => page))].sort((a, b) => a - b);
    },
  };
}

const answer = (entries: object[]) => [JSON.stringify({ entries })];

/** A page of a book, with its printed number, a heading and some text. */
function page(number: string, lines: string[] = []): PdfPage {
  return [
    ...(number ? [{ text: number, x: 500, y: 40 }] : []),
    ...lines.map((text, i) => ({ text, x: 72, y: 80 + i * 14 })),
    ...prose(["common", ...numberedWords(30, `p${number}w`)]).map((piece) => ({
      ...piece,
      y: piece.y + 20 + lines.length * 14,
    })),
  ];
}

// Four pages of front matter, then pages 1 to 8.
const book = [
  page("i"),
  page("ii", ["Contents", "Groups 1", "Subgroups 2", "Rings 4", "Answers 6", "Index 8"]),
  page("iii"),
  page("iv"),
  ...Array.from({ length: 8 }, (_, i) => page(String(i + 1))),
];

const outline = [
  { level: 1, title: "Preface", page: 0 },
  { level: 1, title: "Part One", page: 3 },
  { level: 2, title: "Groups", page: 4 },
  { level: 3, title: "Subgroups", page: 5 },
  { level: 2, title: "Rings", page: 7 },
  { level: 1, title: "Answers", page: 9 },
  { level: 1, title: "Index", page: 11 },
];

const sorted = answer([
  { n: 0, kind: "other" },
  { n: 1, kind: "other" },
  { n: 2, kind: "chapter" },
  { n: 4, kind: "chapter" },
  { n: 5, kind: "answers" },
  { n: 6, kind: "index" },
]);

test("the PDF's outline is sorted into Chapters, answers, index and other", async () => {
  const app = learnerApp(sorted);

  const { source } = await app.add(makePdf(book, { outline }));

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "other: Preface, i to iii",
    "other: Part One, iv to iv",
    "chapter: Groups, 1 to 3",
    "chapter: Rings, 4 to 5",
    "answers: Answers, 6 to 7",
    "index: Index, 8 to 8",
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("the tutor is given the Chapters with the sections in the outline", async () => {
  const app = learnerApp(sorted);
  const { project, source } = await app.add(makePdf(book, { outline }));
  await app.until(source, "found");
  const requests: ModelRequest[] = [];
  app.answerWith((request) => {
    requests.push(request);
    return ["Hi."];
  });

  await app.learner.mutation(api.threads.start, { project, text: "Hi" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(requests[0]!.messages[0]!.text).toContain("Groups (p. 1)\n  Subgroups (p. 2)\nRings (p. 4)\n\n");
});

test("the contents page printed in the book serves when the PDF has no outline", async () => {
  const app = learnerApp(
    answer([
      { title: "Groups", page: 1, kind: "chapter" },
      { title: "Rings", page: "4", kind: "chapter" },
      { title: "Lost", page: "99", kind: "chapter" },
      { title: "Answers", page: "6", kind: "answers" },
      { title: "Index", page: "8", kind: "index" },
    ]),
  );

  const { source } = await app.add(makePdf(book));

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "chapter: Groups, 1 to 3",
    "chapter: Rings, 4 to 5",
    "answers: Answers, 6 to 7",
    "index: Index, 8 to 8",
  ]);
});

test("a printed number that comes twice is the page that fits the order of the contents", async () => {
  const twice = makePdf(["1", "2", "3", "4", "1", "2", "3", "4", "5"].map((n) => page(n)), {
    labels: { 0: "<</S/D>>", 4: "<</S/D>>" },
  });
  const app = learnerApp(
    answer([
      { title: "Preface", page: "3", kind: "other" },
      { title: "Groups", page: "1", kind: "chapter" },
      { title: "Rings", page: "4", kind: "chapter" },
    ]),
  );

  const { source } = await app.add(twice);

  await app.until(source, "found");
  // Groups is three pages long only if it begins on the second page 1.
  expect(await app.listed(source)).toEqual([
    "other: Preface, 3 to 4",
    "chapter: Groups, 1 to 3",
    "chapter: Rings, 4 to 5",
  ]);
});

test("contents lists, answers and the index are left out of search", async () => {
  const app = learnerApp(sorted);

  const { project, source } = await app.add(makePdf(book, { outline }));

  await app.until(source, "found");
  // Page 2 lists the contents, though the outline doesn't say so.
  expect(await app.search(project, "common")).toEqual([1, 3, 4, 5, 6, 7, 8, 9]);
});

test("every page of a printed contents list is left out of search", async () => {
  const long = [
    page("i", ["Groups 1", "Rings 3"]),
    // Its numbers were read apart from its titles.
    page("ii", ["Ideals Fields", "5 6"]),
    page("iii", ["Modules 7", "Lattices 8"]),
    page("iv"),
    ...Array.from({ length: 8 }, (_, i) => page(String(i + 1))),
  ];
  const titles = { Groups: 1, Rings: 3, Ideals: 5, Fields: 6, Modules: 7, Lattices: 8 };
  const app = learnerApp(
    answer(
      Object.entries(titles).map(([title, page], i) => ({
        title: `Chapter ${i + 1}: ${title}`,
        page,
        kind: "chapter",
      })),
    ),
  );

  const { project, source } = await app.add(makePdf(long));

  await app.until(source, "found");
  expect(await app.search(project, "common")).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test("a paper is one Chapter, named after the Source", async () => {
  const app = learnerApp(answer([]));

  const { source, project } = await app.add(makePdf([page("436"), page("437"), page("438")]), "Deep_learning.pdf");

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual(["chapter: Deep learning, 436 to 438"]);
  expect(await app.search(project, "common")).toEqual([1, 2, 3]);
});

/** Numbered pages, some with a large heading at the top, or below some text. */
function notes(count: number, headings: Record<number, string> = {}, textBefore = false, options = {}) {
  // LiteParse takes a line for a heading if it has a few words, beside lines as wide as a page's.
  const line = "the set of all things that have a common part is called a group when it has these";
  return makePdf(
    Array.from({ length: count }, (_, i) => {
      const lines = (from: number, y: number) =>
        [0, 1, 2].map((k) => ({ text: `${line} ${i} ${from + k}`, x: 72, y: y + k * 14 }));
      const title = headings[i + 1];
      return [
        { text: String(i + 1), x: 500, y: 40 },
        ...(textBefore ? lines(0, 100) : []),
        ...(title ? [{ text: title, x: 72, y: 190, size: 24 }] : []),
        ...lines(3, 230),
      ];
    }),
    options,
  );
}

test("a long Source without a contents list is split at its headings", async () => {
  const app = learnerApp(answer([]));

  const { source } = await app.add(
    notes(70, {
      1: "Groups and their subgroups",
      13: "Rings and their ideals",
      14: "Ideals and their quotients",
      25: "Fields and their extensions",
    }),
  );

  await app.until(source, "found");
  // Ideals come too soon after rings, and the one on fields is longer than 40 pages.
  expect(await app.listed(source)).toEqual([
    "chapter: Groups and their subgroups, 1 to 12",
    "chapter: Rings and their ideals, 13 to 24",
    "chapter: Fields and their extensions (1 of 2), 25 to 64",
    "chapter: Fields and their extensions (2 of 2), 65 to 70",
  ]);
});

test("a page with a heading halfway down belongs to the Chapters on both sides", async () => {
  const app = learnerApp(answer([]));

  const { source } = await app.add(notes(50, { 1: "Groups and their subgroups", 20: "Rings and their ideals" }, true));

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "chapter: Groups and their subgroups, 1 to 20",
    "chapter: Rings and their ideals, 20 to 50",
  ]);
});

test("a long Source without headings either is split every 40 pages", async () => {
  const app = learnerApp(answer([]));

  const { source } = await app.add(notes(90));

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "chapter: Pages 1 to 40, 1 to 40",
    "chapter: Pages 41 to 80, 41 to 80",
    "chapter: Pages 81 to 90, 81 to 90",
  ]);
});

const topLevel = [
  "chapter: Preface, i to iii",
  "chapter: Part One, iv to 5",
  "chapter: Answers, 6 to 7",
  "chapter: Index, 8 to 8",
];

test("with the allowance used up, the outline's top level serves until it returns", async () => {
  const until = Date.now() + 3 * 60 * 60_000;
  const problem = { message: "The allowance is used up.", until };
  const app = learnerApp([problem]);

  const { source } = await app.add(makePdf(book, { outline }));

  expect(await app.until(source, "waiting")).toMatchObject({ problem });
  expect(await app.listed(source)).toEqual(topLevel);

  app.answerWith(sorted);
  await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
  expect(fetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60 * 60_000);

  await app.until(source, "found");
  expect((await app.listed(source))[2]).toBe("chapter: Groups, 1 to 3");
  expect((await app.chapters(source)).problem).toBeUndefined();
});

test("signed out, the request runs as soon as the app sees that the Learner has signed in", async () => {
  const signedOut = { message: "The app isn't signed in. Run:", command: "podman compose exec" };
  const app = learnerApp([signedOut], { problem: signedOut });
  const { source } = await app.add(makePdf(book, { outline }));
  expect(await app.until(source, "waiting")).toMatchObject({ problem: signedOut });
  // Still signed out.
  await app.learner.action(api.access.check, { resume: true });
  expect((await app.chapters(source)).state).toBe("waiting");

  app.answerWith(sorted);
  // A look by the clock alone starts nothing. The sign-in may only seem to be in order.
  await app.learner.action(api.access.check, { resume: false });
  expect((await app.chapters(source)).state).toBe("waiting");
  await app.learner.action(api.access.check, { resume: true });

  expect((await app.chapters(source)).state).toBe("finding");
  await app.until(source, "found");
});

test("without a model or an outline, the Source is one Chapter until a model can answer", async () => {
  const app = learnerApp([{ refuse: true }]);
  const { source } = await app.add(makePdf(book));
  await app.until(source, "waiting");
  expect(await app.listed(source)).toEqual(["chapter: Algebra, i to 8"]);

  app.answerWith(answer([{ title: "Groups", page: "1", kind: "chapter" }]));

  // It asks again by itself, though nothing says when a model will answer.
  await vi.advanceTimersByTimeAsync(15_000);
  await app.until(source, "found");
  expect(await app.listed(source)).toEqual(["chapter: Groups, 1 to 8"]);
});

test("a reply that makes no sense is asked for three times, then only by the Learner", async () => {
  const app = learnerApp(["Here are the chapters."]);
  const { source } = await app.add(makePdf(book, { outline }));

  expect(await app.until(source, "not_found")).toMatchObject({
    problem: { message: expect.stringMatching(/made no sense/) },
  });
  await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await app.listed(source)).toEqual(topLevel);

  app.answerWith(sorted);
  await app.learner.mutation(api.chapters.find, { source });
  await app.until(source, "found");
  expect((await app.listed(source))[2]).toBe("chapter: Groups, 1 to 3");
});

test("a section named much like its Chapter isn't taken for the Chapter's beginning", async () => {
  const pdf = notes(6, { 4: "Definition and Examples of Groups" }, true, {
    outline: [
      { level: 1, title: "Rings", page: 0 },
      { level: 1, title: "Groups", page: 3 },
      { level: 1, title: "Fields", page: 5 },
    ],
  });
  const app = learnerApp(answer([0, 1, 2].map((n) => ({ n, kind: "chapter" }))));

  const { source } = await app.add(pdf);

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "chapter: Rings, 1 to 3",
    "chapter: Groups, 4 to 5",
    "chapter: Fields, 6 to 6",
  ]);
});

test("waiting for a model doesn't use up the tries for a reply that makes no sense", async () => {
  const app = learnerApp([{ message: "Busy." }]);
  const { source } = await app.add(makePdf(book, { outline }));
  await app.until(source, "waiting");
  await vi.advanceTimersByTimeAsync(60 * 60_000);

  app.answerWith(["Here are the chapters."]);
  await app.learner.mutation(api.chapters.find, { source });
  await app.until(source, "waiting");
  app.answerWith(sorted);

  await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
  await app.until(source, "found");
  expect(await app.listed(source)).toHaveLength(6);
});

test("an outline that names only the cover doesn't hide the printed contents page", async () => {
  const app = learnerApp(answer([{ title: "Groups", page: "1", kind: "chapter" }]));

  const { source } = await app.add(
    makePdf(book, { outline: [{ level: 1, title: "Cover", page: 0 }] }),
  );

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual(["chapter: Groups, 1 to 8"]);
});

test("a page that ends a Chapter and begins the answers is in the Chapter and in search", async () => {
  const pdf = notes(10, { 8: "Answers to the exercises" }, true, {
    outline: [
      { level: 1, title: "Groups", page: 0 },
      { level: 1, title: "Rings", page: 3 },
      { level: 1, title: "Answers to the exercises", page: 7 },
    ],
  });
  const app = learnerApp(
    answer([
      { n: 0, kind: "chapter" },
      { n: 1, kind: "chapter" },
      { n: 2, kind: "answers" },
    ]),
  );

  const { project, source } = await app.add(pdf);

  await app.until(source, "found");
  expect(await app.listed(source)).toEqual([
    "chapter: Groups, 1 to 3",
    "chapter: Rings, 4 to 8",
    "answers: Answers to the exercises, 8 to 10",
  ]);
  expect(await app.search(project, "common")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test("a book read before the app could find Chapters has them found on request", async () => {
  const app = learnerApp(sorted);
  const { source } = await app.add(makePdf(book, { outline }));
  await app.until(source, "found");
  await app.t.run(async (ctx) => {
    for (const { _id } of await ctx.db.query("jobs").collect()) await ctx.db.delete(_id);
    for (const { _id } of await ctx.db.query("chapters").collect()) await ctx.db.delete(_id);
  });
  expect(await app.chapters(source)).toEqual({ state: "not_found", chapters: [] });

  await app.learner.mutation(api.chapters.find, { source });

  await app.until(source, "found");
  expect(await app.listed(source)).toHaveLength(6);
  // Pressed once more, it changes nothing.
  await app.learner.mutation(api.chapters.find, { source });
  expect((await app.chapters(source)).state).toBe("found");
});

/** A model that takes the request and never answers. */
function neverAnswers() {
  const asked = vi.fn<typeof fetch>(() => new Promise(() => {}));
  vi.stubGlobal("fetch", asked);
  return () => vi.waitFor(() => expect(asked).toHaveBeenCalled(), 4000);
}

test("finding the Chapters carries on by itself after a restart", async () => {
  const app = learnerApp(sorted);
  const asked = neverAnswers();
  const { source } = await app.add(makePdf(book, { outline }));
  await asked();

  app.answerWith(sorted);
  // Stops the action, as when Convex goes down.
  await app.t.run(async (ctx) => {
    for (const { _id, name, state } of await ctx.db.system.query("_scheduled_functions").collect()) {
      if (name.startsWith("findChapters") && state.kind === "inProgress") await ctx.scheduler.cancel(_id);
    }
  });
  expect((await app.chapters(source)).state).toBe("finding");

  await app.until(source, "found");
  expect(await app.listed(source)).toHaveLength(6);
});

test("while one book's Chapters are being found, the next book is read", async () => {
  const app = learnerApp(sorted);
  const asked = neverAnswers();
  const first = await app.add(makePdf(book, { outline }));
  await asked();

  const second = await app.add(makePdf([page("1")]));

  await vi.waitFor(async () => {
    const [source] = await app.learner.query(api.sources.list, { project: second.project });
    expect(source!.status).toBe("ready");
  }, 4000);
  expect((await app.chapters(first.source)).state).toBe("finding");
});

test("another owner can neither see nor find the Chapters", async () => {
  const app = learnerApp(sorted);
  const { source } = await app.add(makePdf(book, { outline }));
  const other = app.t.withIdentity({ subject: "other" });

  const refused = { data: { code: "NO_SOURCE" } };
  await expect(other.query(api.chapters.list, { source })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.chapters.find, { source })).rejects.toMatchObject(refused);
});
