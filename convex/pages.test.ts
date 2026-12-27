// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FAKE_MODEL, fakeFetch, sizeOf } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { makePdf } from "../tests/pdf";
import type { PdfPage } from "../tests/pdf";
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

const SENTENCES = [
  "Every subgroup has a number of cosets called its index",
  "The elements of a group can be multiplied in any order",
  "Two cosets are either equal or have nothing in common",
  "An element and its inverse always give the identity",
  "The order of a subgroup divides the order of the group",
  "Normal subgroups are those whose cosets form a group",
  "Each homomorphism has a kernel that is a normal subgroup",
  "Quotient groups are made from the cosets of a subgroup",
];
/** The lines of a page. All have the same sentences, but none begins or ends like the one before. */
const linesOn = (n: number) => [`Page ${n} begins`, ...SENTENCES.map((_, i) => SENTENCES[(i + n) % SENTENCES.length]!), `Page ${n} ends`];
const laidOut = (lines: string[]): PdfPage => lines.map((text, i) => ({ text, x: 72, y: 100 + i * 14 }));

const MATHS = "$x^2$ and $y^2$ make $z^2$";
const TABLE: PdfPage = [["Name", "Order", "Kind"], ["Klein", "four", "abelian"], ["Cyclic", "five", "abelian"], ["Dihedral", "six", "other"]].flatMap(
  (row, i) => row.map((text, j) => ({ text, x: 72 + j * 120, y: 300 + i * 16 })),
);

const byNumber = (a: number, b: number) => a - b;

const PAGES = 12;
/** Groups is pages 1 to 9, and Rings 10 to 12. All pages have maths unless told otherwise. */
function book({ scans = [], tables = [], plain = [] }: Partial<Record<"scans" | "tables" | "plain", number[]>> = {}) {
  const pages = Array.from({ length: PAGES }, (_, i) => {
    const n = i + 1;
    if (tables.includes(n)) return [...laidOut(linesOn(n)), ...TABLE];
    if (plain.includes(n) || scans.includes(n)) return laidOut(linesOn(n));
    return [...laidOut(linesOn(n)), { text: MATHS, x: 72, y: 300 }];
  });
  // The width of its picture tells the fake which page it is.
  const widths = Object.fromEntries(pages.map((_, i) => [i, 601 + i]));
  const outline = [
    { level: 1, title: "Groups", page: 0 },
    { level: 1, title: "Rings", page: 9 },
    { level: 2, title: "Ideals", page: 10 },
  ];
  return makePdf(pages, { scan: scans.map((n) => n - 1), widths, outline });
}
const pageIn = (request: ModelRequest) =>
  Math.round((sizeOf(request.messages[0]!.images![0]!.base64).width * 72) / 150) - 600;

/** What the vision model makes of a page that it reads well. */
const readWell = (n: number) => [...linesOn(n), "$$x^2 + y^2 = z^2$$"].join("\n");
const refusal = "I can't transcribe this page in full, because it is from a published book.";

const contents = JSON.stringify({ entries: [0, 1].map((n) => ({ n, kind: "chapter" })) });
/** Puts off finding the Concepts, in tests that are about something else. */
const noConcepts = (): Step[] => [{ message: "Busy.", until: Date.now() + 24 * 60 * 60_000 }];

/** Answers for a page, given how often it has been asked for. */
type Reader = (page: number, time: number) => Step[];
const well: Reader = (page) => [readWell(page)];

function learnerApp() {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const asked: number[] = [];
  const held = new Map<number, () => void>();
  let isHolding = false;
  return {
    t,
    learner,
    /** Keeps the model from answering for a page until told to, because drawing one takes real time. */
    hold() {
      isHolding = true;
    },
    /** Waits until exactly these pages are with the model, and no other comes. */
    async inProgress(...pages: number[]) {
      await this.until(async () => held.size, (count) => count >= pages.length);
      await this.wait(1);
      expect([...held.keys()].toSorted(byNumber)).toEqual(pages);
    },
    /** Has the model answer for these pages, or for all from now on. */
    answer(...pages: number[]) {
      isHolding = pages.length > 0;
      for (const page of pages.length > 0 ? pages : [...held.keys()]) {
        held.get(page)!();
        held.delete(page);
      }
    },
    /** The pages that the vision model was asked for, in that order. */
    asked,
    answerWith(read: Reader, others: (request: ModelRequest) => Step[] = noConcepts) {
      const scriptFor = (request: ModelRequest) => {
        if (request.job !== "reading") return others(request);
        const page = pageIn(request);
        asked.push(page);
        return read(page, asked.filter((n) => n === page).length);
      };
      const answer = fakeFetch(scriptFor);
      const gate: typeof fetch = async (url, init) => {
        const request = JSON.parse((init?.body as string | undefined) ?? "{}") as ModelRequest;
        if (isHolding && request.job === "reading") {
          await new Promise<void>((resolve) => void held.set(pageIn(request), resolve));
        }
        return await answer(url, init);
      };
      vi.stubGlobal("fetch", gate);
    },
    async until<Value>(what: () => Promise<Value>, isSo: (value: Value) => boolean) {
      for (let waited = 0; waited < 4000; waited++) {
        const value = await what();
        if (isSo(value)) return value;
        await vi.advanceTimersByTimeAsync(100);
        await new Promise((resolve) => void realTimeout(resolve, 1));
      }
      throw new Error(`It is still ${JSON.stringify(await what())}.`);
    },
    /** Lets some time pass, with enough real time for pages to be drawn. */
    async wait(seconds: number) {
      for (let i = 0; i < 20; i++) {
        await vi.advanceTimersByTimeAsync((seconds * 1000) / 20);
        await new Promise((resolve) => void realTimeout(resolve, 10));
      }
    },
    /** Adds the book, and waits for its Chapters. */
    async withBook(pdf = book()) {
      this.answerWith(well, () => [contents]);
      const file = await t.run((ctx) => ctx.storage.store(new Blob([pdf])));
      const added = await learner.mutation(api.projects.create, { file, fileName: "Algebra.pdf" });
      const { chapters } = await this.until(
        () => learner.query(api.chapters.list, { source: added.source }),
        ({ state }) => state === "found",
      );
      return { ...added, groups: chapters[0]!._id, rings: chapters[1]!._id };
    },
    start: (chapter: Id<"chapters">) => learner.mutation(api.chapters.start, { chapter }),
    reading: (source: Id<"sources">) => learner.query(api.pages.reading, { source }),
    state: (source: Id<"sources">, n: number) => learner.query(api.pages.state, { source, n }),
    /** Goes on until so many of the pages have been read. */
    reaches(source: Id<"sources">, read: number) {
      return this.until(() => this.reading(source), ({ progress }) => progress?.read === read);
    },
    /** Goes on until no page is left. At least one must have been asked for. */
    finished(source: Id<"sources">) {
      return this.until(() => this.reading(source), ({ progress }) => progress === null && asked.length > 0);
    },
    /** What later work on a page starts from. The page shows none of it yet. */
    saved: (source: Id<"sources">, n: number) =>
      t.run(async (ctx) => {
        const page = await ctx.db
          .query("pages")
          .withIndex("by_source", (q) => q.eq("source", source).eq("n", n))
          .unique();
        const passages = await ctx.db
          .query("passages")
          .withIndex("by_source", (q) => q.eq("source", source).eq("page", n))
          .collect();
        return { ...page!, passages: passages.map(({ text }) => text) };
      }),
    /** Ends everything that is running, as a restart does. */
    restart: () =>
      t.run(async (ctx) => {
        for (const { _id, state } of await ctx.db.system.query("_scheduled_functions").collect()) {
          if (state.kind === "inProgress") await ctx.scheduler.cancel(_id);
        }
      }),
  };
}

test("starting a Chapter has its scans and its pages with maths or tables read, while its Concepts are found", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook(book({ plain: [1, 4, 5, 6, 7], scans: [2, 9], tables: [3] }));
  // Finding the Concepts takes longer than all of the pages.
  app.answerWith(well, () => [4 * 60_000]);

  const thread = await app.start(groups);
  await app.finished(source);

  expect(app.asked.toSorted(byNumber)).toEqual([2, 3, 8, 9]);
  expect(await app.learner.query(api.concepts.progress, { thread })).toMatchObject({ state: "finding" });
  const page = await app.saved(source, 8);
  expect(page.vision).toEqual({ text: readWell(8), model: FAKE_MODEL });
  expect(page.text).toContain("$x^2$ and $y^2$ make $z^2$");
  expect(page.passages).toEqual([readWell(8).replaceAll(/\s+/g, " ")]);
  // One that nobody had to read stays as it was.
  expect(await app.saved(source, 4)).toMatchObject({ status: "waiting", passages: [expect.stringContaining("cosets")] });
});

test("the Source's page shows how many pages have been read, a few at a time", async () => {
  const app = learnerApp();
  const { source, groups, rings } = await app.withBook();
  app.answerWith(well);
  app.hold();
  expect(await app.reading(source)).toEqual({ progress: null, mayHaveErrors: [] });

  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  expect(await app.reading(source)).toEqual({ progress: { read: 0, of: 9 }, mayHaveErrors: [] });
  app.answer(2);
  await app.inProgress(1, 3, 4, 5, 6);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 1, of: 9 } });
  expect((await app.saved(source, 2)).status).toBe("read");
  app.answer();
  await app.finished(source);

  // The first Chapter's pages don't count again.
  app.hold();
  await app.start(rings);
  await app.inProgress(10, 11, 12);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 0, of: 3 } });
});

test("a page with a passage left out is read once more", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const leftOut = readWell(3).split("\n").slice(0, 3).join("\n");
  app.answerWith((page, time) => {
    if (page === 3 && time === 1) return [leftOut];
    return [page === 4 ? `\`\`\`markdown\n${readWell(4)}\n\`\`\`` : readWell(page)];
  });

  await app.start(groups);
  const { mayHaveErrors } = await app.finished(source);

  expect(app.asked.filter((n) => n === 3)).toHaveLength(2);
  expect(app.asked).toHaveLength(10);
  expect(mayHaveErrors).toEqual([]);
  expect((await app.saved(source, 3)).vision?.text).toBe(readWell(3));
  // What the model puts around its reply isn't on the page.
  expect((await app.saved(source, 4)).vision?.text).toBe(readWell(4));
});

test("a passage left out is noticed though its words are elsewhere on the page, and another order is not", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const [first, ...lines] = linesOn(3);
  const scattered = lines.slice(0, 4).join(" ").split(" ");
  // One of the missing words at a time, between words that are not.
  const others = scattered.map((word) => `${word} so we see here once more`);
  const leftOut = [first, ...others, ...lines.slice(4)].join("\n");
  app.answerWith((page, time) => {
    if (page === 3 && time === 1) return [leftOut];
    return [page === 4 ? readWell(4).split("\n").toReversed().join("\n") : readWell(page)];
  });

  await app.start(groups);
  await app.finished(source);

  expect(app.asked.toSorted(byNumber)).toEqual([1, 2, 3, 3, 4, 5, 6, 7, 8, 9]);
});

test("a page that is read badly twice keeps its text and is marked", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const before = await app.saved(source, 2);
  app.answerWith((page) => {
    if (page === 2) return [refusal];
    // Claude itself, not the model's words, can refuse as well.
    if (page === 5) return [{ message: "Claude declined to answer this.", onlyThis: true }];
    return page === 6 ? [""] : [readWell(page)];
  });

  await app.start(groups);
  const { mayHaveErrors, problem } = await app.finished(source);

  expect(mayHaveErrors).toEqual([2, 5, 6].map((n) => ({ n, printed: String(n) })));
  expect(problem).toBeUndefined();
  expect(app.asked.filter((n) => [2, 5, 6].includes(n)).toSorted(byNumber)).toEqual([2, 2, 5, 5, 6, 6]);
  expect(await app.saved(source, 2)).toEqual({ ...before, status: "may_have_errors" });
  expect(await app.state(source, 2)).toBe("may_have_errors");
  expect(await app.state(source, 3)).toBeNull();
});

test("a refusal is noticed on a page with hardly any text, but not in a book that begins like one", async () => {
  const app = learnerApp();
  const pages = [
    [{ text: "I cannot say what a group is, said the student.", x: 72, y: 100 }],
    [{ text: "Figure 1", x: 72, y: 100 }],
  ];
  const { source, project } = await app.withBook();
  app.answerWith(well, () => [JSON.stringify({ entries: [] })]);
  const file = await app.t.run((ctx) =>
    ctx.storage.store(new Blob([makePdf(pages, { scan: true, widths: { 0: 601, 1: 602 } })])),
  );
  const short = await app.learner.mutation(api.sources.add, { project, file, fileName: "Short.pdf" });
  const { chapters } = await app.until(
    () => app.learner.query(api.chapters.list, { source: short }),
    ({ state }) => state === "found",
  );
  app.answerWith((page) => [page === 1 ? "I cannot say what a group is, said the student." : refusal]);

  await app.start(chapters[0]!._id);

  expect((await app.finished(short)).mayHaveErrors).toEqual([{ n: 2, printed: "2" }]);
  expect(await app.reading(source)).toMatchObject({ progress: null });
});

test("on a sheet of one page, a passage left out is noticed, and so is a page that is called empty", async () => {
  const app = learnerApp();
  const { project } = await app.withBook();
  const formulas = ["$a = b$", "$b = c$", "$a = c$", "$c = d$"];
  const sheets = [linesOn(1), formulas].map((lines) => makePdf([laidOut(lines)], { scan: true, widths: { 0: 601 } }));
  const replies = [linesOn(1).slice(-3).join("\n"), "[empty page]"];
  for (const [i, sheet] of sheets.entries()) {
    app.answerWith(well, () => [JSON.stringify({ entries: [] })]);
    const file = await app.t.run((ctx) => ctx.storage.store(new Blob([sheet])));
    const source = await app.learner.mutation(api.sources.add, { project, file, fileName: `Sheet ${i}.pdf` });
    const { chapters } = await app.until(
      () => app.learner.query(api.chapters.list, { source }),
      ({ state }) => state === "found",
    );
    app.asked.length = 0;
    app.answerWith(() => [replies[i]!]);
    await app.start(chapters[0]!._id);
    expect((await app.finished(source)).mayHaveErrors).toEqual([{ n: 1, printed: "1" }]);
  }
});

test("after a restart, only the pages in progress are read again", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  app.answerWith(well);
  app.hold();
  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  app.answer(1, 2, 3);
  await app.inProgress(4, 5, 6, 7, 8);
  app.asked.length = 0;

  await app.restart();
  app.answer();
  app.asked.length = 0;
  const { mayHaveErrors } = await app.finished(source);

  expect(app.asked.toSorted(byNumber)).toEqual([4, 5, 6, 7, 8, 9]);
  expect(mayHaveErrors).toEqual([]);
});

test("with the allowance used up, reading waits as a whole and goes on when it returns", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const until = Date.now() + 60 * 60_000;
  const problem = { message: "Your Claude allowance is used up.", until };
  app.answerWith((page) => (page === 1 ? [readWell(1)] : [problem]));
  app.hold();

  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  app.answer(1);
  await app.inProgress(2, 3, 4, 5, 6);
  app.answer();
  await app.wait(50 * 60);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 1, of: 9 }, problem });
  // The other three weren't even tried.
  expect(app.asked.toSorted(byNumber)).toEqual([1, 2, 3, 4, 5, 6]);

  app.asked.length = 0;
  app.answerWith(well);
  await app.wait(11 * 60);
  expect(await app.finished(source)).toEqual({ progress: null, mayHaveErrors: [] });
  expect(app.asked.toSorted(byNumber)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
});

test("with the allowance nearly used up, the page is kept and the others wait", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const until = Date.now() + 60 * 60_000;
  const nearLimit = { message: "Your Claude allowance is nearly used up.", until };
  app.answerWith((page) => [page === 4 ? refusal : readWell(page), { model: FAKE_MODEL, nearLimit }]);
  app.hold();

  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  app.answer();
  await app.wait(50 * 60);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 4, of: 9 }, problem: nearLimit });
  expect(app.asked).toHaveLength(5);
  expect(await app.state(source, 7)).toBe("waiting");

  app.asked.length = 0;
  app.answerWith(well);
  await app.wait(11 * 60);
  expect(await app.finished(source)).toEqual({ progress: null, mayHaveErrors: [] });
  expect(app.asked.toSorted(byNumber)).toEqual([4, 6, 7, 8, 9]);
});

test("a page that gets no answer though others do is given up in the end", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  app.answerWith((page) => (page === 2 ? [{ message: "Claude couldn't answer." }] : [2000, readWell(page)]));

  await app.start(groups);
  for (let i = 0; i < 10; i++) await app.wait(60);
  const { mayHaveErrors, problem } = await app.finished(source);

  expect(mayHaveErrors).toEqual([{ n: 2, printed: "2" }]);
  expect(problem).toBeUndefined();
  // The first try could have been anything. The next three count.
  expect(app.asked.toSorted(byNumber)).toEqual([1, 2, 2, 2, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("a page that is left alone without an answer doesn't hold up the next Chapter", async () => {
  const app = learnerApp();
  const { source, groups, rings } = await app.withBook();
  app.answerWith((page) => (page === 9 ? [5000, { message: "Claude couldn't answer." }] : [readWell(page)]));
  await app.start(groups);
  await app.wait(2 * 60 * 60);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 8, of: 9 }, mayHaveErrors: [] });

  await app.start(rings);
  await app.wait(60);
  expect(app.asked).toEqual(expect.arrayContaining([10, 11, 12]));
});

test("while no page gets an answer, none is given up", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  const problem = { message: "Claude is busy or out of order." };
  app.answerWith(() => [problem]);

  await app.start(groups);
  await app.wait(3 * 60 * 60);
  expect(await app.reading(source)).toEqual({ progress: { read: 0, of: 9 }, problem, mayHaveErrors: [] });

  app.answerWith(well);
  await app.wait(6 * 60 * 60);
  expect(await app.finished(source)).toEqual({ progress: null, mayHaveErrors: [] });
});

test("another book that waits for the same reason says so", async () => {
  const app = learnerApp();
  const first = await app.withBook();
  const problem = { message: "Your Claude allowance is used up.", until: Date.now() + 60 * 60_000 };
  app.answerWith(() => [problem]);
  await app.start(first.groups);
  await app.until(() => app.reading(first.source), (reading) => reading.problem !== undefined);

  app.answerWith(well, () => [contents]);
  const file = await app.t.run((ctx) => ctx.storage.store(new Blob([book()])));
  const second = await app.learner.mutation(api.sources.add, { project: first.project, file, fileName: "Rings.pdf" });
  const { chapters } = await app.until(
    () => app.learner.query(api.chapters.list, { source: second }),
    ({ state }) => state === "found",
  );
  expect((await app.reading(second)).problem).toBeUndefined();
  app.answerWith(well);
  await app.start(chapters[1]!._id);
  await app.until(() => app.reading(second), ({ progress }) => progress !== null);
  expect(await app.reading(second)).toMatchObject({ progress: { read: 0, of: 3 }, problem });
});

test("the page that the Learner opened last goes first", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook();
  app.answerWith(well);
  app.hold();
  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  const open = (n: number) => app.learner.mutation(api.pages.opened, { source, n });

  expect(await app.state(source, 7)).toBe("waiting");
  await open(7);
  await app.wait(1);
  await open(9);
  // The first is being read, and the other isn't to be.
  await open(1);
  await open(12);

  app.answer(1);
  await app.inProgress(2, 3, 4, 5, 9);
  app.answer(2);
  await app.inProgress(3, 4, 5, 7, 9);
  app.answer(3);
  await app.inProgress(4, 5, 6, 7, 9);
});

test("a page's text says how far it can be trusted, and the better text takes its place", async () => {
  const app = learnerApp();
  const { source, groups } = await app.withBook(book({ plain: [4] }));
  app.answerWith((page) => [page === 2 ? refusal : readWell(page)]);
  app.hold();
  const text = (n: number) => app.learner.query(api.pages.text, { source, n });
  expect(await text(1)).toMatchObject({ state: "unread" });

  await app.start(groups);
  await app.inProgress(1, 2, 3, 5, 6);
  // One that is being read, and one that isn't yet.
  for (const n of [1, 7]) {
    expect(await text(n)).toMatchObject({ state: "waiting", text: expect.stringContaining(`Page ${n} ends`) });
  }
  // This one has nothing that LiteParse gets wrong.
  expect(await text(4)).toMatchObject({ state: "unread" });
  app.answer();
  await app.finished(source);

  expect(await text(1)).toMatchObject({ state: "read", text: readWell(1) });
  expect(await text(2)).toMatchObject({ state: "may_have_errors", text: expect.stringContaining("Page 2 ends") });
});

test("a message that the Learner sends goes ahead of the pages", async () => {
  const app = learnerApp();
  const { project, source, groups } = await app.withBook();
  app.answerWith(well, ({ job }) => (job === "tutoring" ? [100_000, "Go on."] : noConcepts()));
  app.hold();
  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);

  const thread = await app.learner.mutation(api.threads.start, { project, text: "What is a coset?" });
  app.answer(1, 2);
  // Those in progress are finished, and no others begun.
  await app.inProgress(3, 4, 5);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 2, of: 9 } });

  await app.learner.mutation(api.messages.stop, { thread });
  await app.inProgress(3, 4, 5, 6, 7);
});

test("reading goes on once the Thread of the reply it waits for is deleted", async () => {
  const app = learnerApp();
  const { project, source, groups } = await app.withBook();
  app.answerWith(well, ({ job }) => (job === "tutoring" ? [100_000, "Go on."] : noConcepts()));
  app.hold();
  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);
  const thread = await app.learner.mutation(api.threads.start, { project, text: "What is a coset?" });
  app.answer(1, 2);
  await app.inProgress(3, 4, 5);

  await app.learner.mutation(api.threads.remove, { thread });

  await app.inProgress(3, 4, 5, 6, 7);
  expect(await app.reading(source)).toMatchObject({ progress: { read: 2, of: 9 } });
});

test("reading goes on once a reply has ended by itself, well or badly", async () => {
  const app = learnerApp();
  const { project, groups } = await app.withBook();
  const replies: Step[][] = [[20_000, "Go on."], [20_000, { message: "Busy." }]];
  app.answerWith(well, ({ job }) => (job === "tutoring" ? replies.shift()! : noConcepts()));
  app.hold();
  await app.start(groups);
  await app.inProgress(1, 2, 3, 4, 5);

  await app.learner.mutation(api.threads.start, { project, text: "What is a coset?" });
  app.answer(1);
  await app.inProgress(2, 3, 4, 5);
  await app.wait(20);
  await app.inProgress(2, 3, 4, 5, 6);

  await app.learner.mutation(api.threads.start, { project, text: "And an index?" });
  app.answer(2);
  await app.inProgress(3, 4, 5, 6);
  await app.wait(20);
  await app.inProgress(3, 4, 5, 6, 7);
  expect(replies).toEqual([]);
});

test("the Concepts are looked for in the best text there is, and a kept reply still fits", async () => {
  const app = learnerApp();
  const { rings, source } = await app.withBook();
  const isForParts = ({ messages }: ModelRequest) => messages[0]!.text.startsWith("Split each Concept");
  const parts = [JSON.stringify({ concepts: ["c1", "c2"].map((id) => ({ id, parts: ["one", "two"] })) })];
  const find = () => app.learner.mutation(api.concepts.find, { chapter: rings });
  const shown: string[] = [];
  const concept = { name: "Idea", shows: "Can say it.", section: "s3", pages: [11] };
  // LiteParse's words, which won't be in the vision model's text.
  const concepts = [{ ...concept, id: "c1", quote: MATHS }, { ...concept, id: "c2", pages: [12], quote: "Page 12 begins" }];
  const others = (request: ModelRequest): Step[] => {
    if (isForParts(request)) return noConcepts();
    shown.push(request.messages[0]!.text);
    // The first try comes to nothing, before any page has been read.
    return shown.length === 1 ? noConcepts() : [JSON.stringify({ concepts, links: [] })];
  };
  app.answerWith(well, others);
  app.hold();
  const thread = await app.start(rings);
  const state = async () => (await app.learner.query(api.concepts.progress, { thread }))?.state;
  await app.inProgress(10, 11, 12);
  await app.until(state, (now) => now === "waiting");

  app.answer(10);
  await app.inProgress(11, 12);
  await find();
  await app.until(async () => shown.length, (count) => count === 2);
  await app.until(state, (now) => now === "waiting");
  expect(shown.map((text) => text.split("$$x^2 + y^2 = z^2$$").length - 1)).toEqual([0, 1]);

  app.answer();
  await app.finished(source);
  app.answerWith(well, () => parts);
  await find();
  await app.until(state, (now) => now === "found");
  const found = await app.t.run((ctx) => ctx.db.query("concepts").collect());
  expect(found.map(({ quotes }) => quotes[0]!.page)).toEqual([11, 12]);
});

test("another owner can see nothing of a Source's pages, nor move them", async () => {
  const app = learnerApp();
  const { source } = await app.withBook();
  const other = app.t.withIdentity({ subject: "other" });

  const refused = { data: { code: "NO_SOURCE" } };
  await expect(other.query(api.pages.reading, { source })).rejects.toMatchObject(refused);
  await expect(other.query(api.pages.state, { source, n: 1 })).rejects.toMatchObject(refused);
  await expect(other.mutation(api.pages.opened, { source, n: 1 })).rejects.toMatchObject(refused);
});
