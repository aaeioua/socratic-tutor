// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import fs from "node:fs";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import { COPY_PROTECTED, makePdf, NEEDS_PASSWORD, numberedWords, prose } from "../tests/pdf";
import type { PdfPage } from "../tests/pdf";
import { newLanguagesFolder } from "../tests/scan";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

// LiteParse's reasons for refusing a file go to the log.
vi.spyOn(console, "error").mockImplementation(() => undefined);
// Each Source that was read has its Chapters found next. Here it has none.
vi.stubGlobal("fetch", fakeFetch(() => ['{"entries": []}']));
afterEach(() => vi.useRealTimers());
const folder = newLanguagesFolder();
vi.stubEnv("LANGUAGES_FOLDER", folder);
afterAll(() => fs.rmSync(folder, { recursive: true }));

const onePage = () => makePdf([prose(["A", "group", "is", "a", "set."])]);

function learnerApp() {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const upload = (bytes: Uint8Array<ArrayBuffer>) =>
    t.run((ctx) => ctx.storage.store(new Blob([bytes])));

  return {
    t,
    learner,
    upload,
    async startProject(bytes: Uint8Array<ArrayBuffer>, fileName = "Algebra.pdf") {
      return await learner.mutation(api.projects.create, { file: await upload(bytes), fileName });
    },
    async add(project: Id<"projects">, bytes: Uint8Array<ArrayBuffer>, fileName: string) {
      return await learner.mutation(api.sources.add, { project, file: await upload(bytes), fileName });
    },
    sources: (project: Id<"projects">) => learner.query(api.sources.list, { project }),
    /** Waits until nothing is being worked on, and returns the Project's Sources. */
    async settled(project: Id<"projects">, timeout = 4000) {
      return await vi.waitFor(async () => {
        const sources = await this.sources(project);
        for (const { status } of sources) expect(status).toMatch(/ready|failed/);
        return sources;
      }, timeout);
    },
    /** What later work on a Source starts from. The page shows none of it yet. */
    saved: (source: Id<"sources">) =>
      t.run(async (ctx) => ({
        pages: await ctx.db
          .query("pages")
          .withIndex("by_source", (q) => q.eq("source", source))
          .collect(),
        positions: await ctx.db
          .query("positions")
          .withIndex("by_source", (q) => q.eq("source", source))
          .collect(),
        passages: await ctx.db
          .query("passages")
          .withIndex("by_source", (q) => q.eq("source", source))
          .collect(),
      })),
  };
}

test("a PDF starts a Project named after it, and is read", async () => {
  const app = learnerApp();
  const pdf = makePdf([prose(["A", "group", "is", "a", "set."]), prose(["A", "ring", "has", "two."])]);

  const { project, source } = await app.startProject(pdf, "Abstract_Algebra.pdf");

  expect(await app.learner.query(api.projects.list, {})).toEqual([
    { _id: project, name: "Abstract Algebra" },
  ]);
  expect(await app.settled(project)).toEqual([
    { _id: source, name: "Abstract Algebra", kind: "pdf", status: "ready", pageCount: 2, pagesRead: 2 },
  ]);
  const { pages, positions } = await app.saved(source);
  expect(pages.map(({ n, text }) => [n, text.trim()])).toEqual([
    [1, "A group is a set."],
    [2, "A ring has two."],
  ]);
  expect(positions).toMatchObject([
    { page: 1, items: [{ text: "A group is a set.", x: 72 }] },
    { page: 2, items: [{ text: "A ring has two.", x: 72 }] },
  ]);
});

test("a Project holds several Sources, in the order they were added", async () => {
  const app = learnerApp();
  const { project } = await app.startProject(onePage(), "Algebra.pdf");

  await app.add(project, onePage(), "Topology.PDF");

  const sources = await app.settled(project);
  expect(sources.map(({ name, status }) => [name, status])).toEqual([
    ["Algebra", "ready"],
    ["Topology", "ready"],
  ]);
});

test("one Source is read at a time, and the rest wait their turn", async () => {
  vi.useFakeTimers();
  const app = learnerApp();
  const { project } = await app.startProject(onePage(), "First.pdf");
  await app.add(project, onePage(), "Second.pdf");
  // The turns are taken across Projects.
  const other = await app.startProject(onePage(), "Third.pdf");
  const statuses = async () =>
    [...(await app.sources(project)), ...(await app.sources(other.project))].map(
      ({ status }) => status,
    );
  expect(await statuses()).toEqual(["reading", "waiting", "waiting"]);

  const seen = new Set<string>();
  while ((await statuses()).some((status) => status !== "ready")) {
    await vi.advanceTimersToNextTimerAsync();
    seen.add((await statuses()).join(" "));
  }

  expect([...seen].every((all) => all.split("reading").length <= 2)).toBe(true);
  expect(seen).toContain("ready reading waiting");
  expect(seen).toContain("ready ready reading");
});

test("a very long book is read to its last page", async () => {
  const app = learnerApp();
  const pdf = makePdf(Array.from({ length: 1200 }, (_, i) => prose(numberedWords(20, `p${i + 1}w`))));

  const { project, source } = await app.startProject(pdf);

  expect(await app.settled(project)).toMatchObject([{ pageCount: 1200, pagesRead: 1200 }]);
  const { pages } = await app.saved(source);
  expect(pages).toHaveLength(1200);
  expect(pages.at(-1)?.text).toContain("p1200w20");
});

test("a page with very many pieces of text keeps the position of each", async () => {
  const app = learnerApp();
  const pieces = Array.from({ length: 9000 }, (_, i) => ({
    text: `${i}`,
    x: 10 + (i % 60) * 60,
    y: 100 + Math.floor(i / 60) * 20,
  }));

  const { project, source } = await app.startProject(makePdf([pieces], { size: [3700, 3200] }));

  // It takes three seconds on a fast computer that does nothing else.
  expect(await app.settled(project, 20_000)).toMatchObject([{ status: "ready" }]);
  const { positions } = await app.saved(source);
  expect(positions.flatMap(({ items }) => items)).toHaveLength(9000);
}, 30_000);

test("the text is cut into passages of 200 words, sharing 40 with the next", async () => {
  const app = learnerApp();
  const pdf = makePdf([prose(numberedWords(400, "a")), prose(numberedWords(150, "b"))]);

  const { project, source } = await app.startProject(pdf);
  await app.settled(project);

  const { passages } = await app.saved(source);
  const ends = passages.map(({ page, n, text }) => {
    const words = text.split(" ");
    return [page, n, words[0], words.at(-1)];
  });
  expect(ends).toEqual([
    [1, 0, "a1", "a200"],
    [1, 1, "a161", "a360"],
    [1, 2, "a321", "a400"],
    [2, 0, "b1", "b150"],
  ]);
});

test("a passage is found by its words, within its Project", async () => {
  const app = learnerApp();
  const page = (word: string) => makePdf([prose([...numberedWords(30), word])]);
  const first = await app.startProject(page("quotient"));
  const second = await app.startProject(page("quotient"));
  await app.settled(first.project);
  await app.settled(second.project);

  const found = await app.t.run((ctx) =>
    ctx.db
      .query("passages")
      .withSearchIndex("search", (q) => q.search("text", "quotient").eq("project", first.project))
      .collect(),
  );

  expect(found.map(({ source, page }) => [source, page])).toEqual([[first.source, 1]]);
});

/** Pages that show the given numbers at the top, where a book has them. */
function numbered(numbers: string[]): PdfPage[] {
  return numbers.map((number, i) => [
    ...(number ? [{ text: number, x: 500, y: 40 }] : []),
    { text: "Chapter 1", x: 72, y: 40 },
    ...prose(numberedWords(20, `p${i + 1}w`)),
  ]);
}

const appendix = (count: number) => numbered(Array.from({ length: count }, () => ""));

const LABELS = { 0: "<</S/r>>", 2: "<</S/D>>" };

test.each<[string, PdfPage[], Record<number, string> | undefined, string[]]>([
  [
    "from the PDF's labels",
    numbered(["", "", "", "", "", ""]),
    LABELS,
    ["i", "ii", "1", "2", "3", "4"],
  ],
  [
    "from the page headers when there are no labels, counting on where one is missing",
    numbered(["", "ii", "iii", "iv", "", "2", "3", "", "5"]),
    undefined,
    ["i", "ii", "iii", "iv", "1", "2", "3", "4", "5"],
  ],
  [
    "from the page headers when the labels are wrong",
    numbered(["i", "ii", "iii", "iv", "1", "2", "3"]),
    LABELS,
    ["i", "ii", "iii", "iv", "1", "2", "3"],
  ],
  [
    "from the PDF's labels where they agree with the page headers, and a page shows none",
    [...numbered(["1", "2", "3", "4"]), ...appendix(2)],
    { 0: "<</S/D>>", 4: "<</S/D/P(A-)>>" },
    ["1", "2", "3", "4", "A-1", "A-2"],
  ],
  [
    "in brackets for a page before the PDF's labels begin",
    appendix(4),
    { 0: "<<>>", 2: "<</S/D>>" },
    ["[1]", "[2]", "1", "2"],
  ],
  [
    "from numbers with spaces between their digits",
    numbered(["4 3 6 | N A T U R E", "4 3 7 | N A T U R E", "4 3 8 | N A T U R E"]),
    undefined,
    ["436", "437", "438"],
  ],
  [
    "from the PDF's own count when nothing else says",
    numbered(["", "", "7", "", ""]),
    undefined,
    ["1", "2", "3", "4", "5"],
  ],
  [
    "in brackets for a page before the book's own numbers begin",
    numbered(["", "", "", "2", "3", "4", "5"]),
    undefined,
    ["[1]", "[2]", "1", "2", "3", "4", "5"],
  ],
])("the printed page number comes %s", async (_name, pages, labels, expected) => {
  const app = learnerApp();

  const { project, source } = await app.startProject(makePdf(pages, { labels }));
  await app.settled(project);

  const saved = await app.saved(source);
  expect(saved.pages.map(({ printed }) => printed)).toEqual(expected);
});

test("a page is found by its printed number, and shows it, once the book is read", async () => {
  vi.useFakeTimers();
  const app = learnerApp();
  const { learner } = app;
  const book = makePdf(appendix(5), { labels: { 0: "<<>>", 1: "<</S/r>>", 3: "<</S/D/P(A-)>>" } });
  const { project, source } = await app.startProject(book);
  const find = (printed: string) => learner.query(api.pages.find, { source, printed });
  const printedOn = (n: number) => learner.query(api.pages.printedOn, { source, n });

  while ((await app.sources(project))[0]?.status !== "ready") {
    // The PDF's own count would pass for a printed number.
    expect(await find("2")).toBeNull();
    expect(await printedOn(2)).toBeNull();
    await vi.advanceTimersToNextTimerAsync();
  }

  expect(await printedOn(1)).toBe("[1]");
  expect(await printedOn(3)).toBe("ii");
  expect(await printedOn(6)).toBeNull();
  expect(await find(" ii ")).toBe(3);
  expect(await find("II")).toBe(3);
  expect(await find("a-2")).toBe(5);
  expect(await find("[1]")).toBe(1);
  expect(await find("2")).toBeNull();
});

test("the file can be opened before the Source is read, by its owner only", async () => {
  vi.useFakeTimers();
  const app = learnerApp();
  const { source } = await app.startProject(onePage());

  expect(await app.learner.query(api.sources.fileUrl, { source })).toMatch(/^https?:/);

  const other = app.t.withIdentity({ subject: "someone else" });
  const refused = { data: { code: "NO_SOURCE" } };
  await expect(other.query(api.sources.fileUrl, { source })).rejects.toMatchObject(refused);
  await expect(other.query(api.pages.printedOn, { source, n: 1 })).rejects.toMatchObject(refused);
  await expect(other.query(api.pages.find, { source, printed: "1" })).rejects.toMatchObject(refused);
});

test("a scan with a hidden text layer is read", async () => {
  const app = learnerApp();
  const scan = makePdf([prose(["A", "group", "is", "a", "set."])], { scan: true });

  const { project, source } = await app.startProject(scan);

  expect(await app.settled(project)).toMatchObject([{ status: "ready", pageCount: 1 }]);
  expect((await app.saved(source)).pages[0]?.text).toContain("A group is a set.");
});

const text = [prose(["Some", "text."])];
const stamp = [{ text: "Downloaded from a library on 1 May 2020", x: 200, y: 780 }];
const bytes = (content: string) => new Uint8Array(Buffer.from(content));

test.each([
  ["with a password", makePdf(text, { encrypt: NEEDS_PASSWORD }), /needs a password/],
  ["with copy protection", makePdf(text, { encrypt: COPY_PROTECTED }), /copy-protected/],
  ["that is damaged", bytes("%PDF-1.7\nThe rest never arrived."), /damaged/],
  ["with nothing on most of its pages", makePdf([...text, [], [], [], []], { scan: true }), /hardly any text/],
  [
    "with only a stamp on each page",
    makePdf([stamp, stamp, stamp, stamp, stamp, stamp], { scan: true }),
    /hardly any text/,
  ],
  ["of another kind", bytes("PK\u0003\u0004 mimetype application/epub+zip"), /isn't a PDF/],
])("a file %s is refused with its reason, and another can take its place", async (_name, file, why) => {
  const app = learnerApp();

  const { project, source } = await app.startProject(file, "Bad.pdf");

  const [refused] = await app.settled(project);
  expect(refused).toMatchObject({ status: "failed", problem: expect.stringMatching(why) });
  expect(await app.saved(source)).toEqual({ pages: [], positions: [], passages: [] });

  const replacement = { file: await app.upload(onePage()), fileName: "Good.pdf" };
  await app.learner.mutation(api.sources.tryAgain, { source, replacement });
  expect(await app.settled(project)).toEqual([
    { _id: source, name: "Good", kind: "pdf", status: "ready", pageCount: 1, pagesRead: 1 },
  ]);
});

test("a refused file can be read again as it is, and doesn't hold up the next", async () => {
  const app = learnerApp();
  const { project, source } = await app.startProject(bytes("Notes"), "Notes.pdf");
  await app.add(project, onePage(), "Algebra.pdf");
  const outcome = [
    { name: "Notes", status: "failed" },
    { name: "Algebra", status: "ready" },
  ];
  expect(await app.settled(project)).toMatchObject(outcome);

  await app.learner.mutation(api.sources.tryAgain, { source });

  expect(await app.settled(project)).toMatchObject(outcome);
});

/** Stops the action that is reading a Source, as when Convex goes down. */
async function cutShort(app: ReturnType<typeof learnerApp>) {
  await app.t.run(async (ctx) => {
    for (const { _id, name, state } of await ctx.db.system.query("_scheduled_functions").collect()) {
      if (name.startsWith("readText") && state.kind === "pending") await ctx.scheduler.cancel(_id);
    }
  });
}

test("reading that is cut short carries on by itself", async () => {
  vi.useFakeTimers();
  const app = learnerApp();
  const { project } = await app.startProject(onePage());
  await cutShort(app);
  // Long enough for the app to notice.
  await vi.advanceTimersByTimeAsync(3000);

  expect(await app.settled(project)).toMatchObject([{ status: "ready", pagesRead: 1 }]);
});

test("reading that is cut short every time gives up, and the next Source gets its turn", async () => {
  vi.useFakeTimers();
  const app = learnerApp();
  const { project, source } = await app.startProject(onePage(), "Huge.pdf");
  await app.add(project, onePage(), "Algebra.pdf");
  // What was saved before it stopped, which a search would find.
  await app.t.run(async (ctx) => {
    const about = { owner: "learner", project, source, page: 1 };
    for (let n = 0; n < 250; n++) await ctx.db.insert("passages", { ...about, n, text: "Half" });
  });
  for (let i = 0; i < 3; i++) {
    await cutShort(app);
    await vi.advanceTimersByTimeAsync(3000);
  }

  expect(await app.settled(project)).toMatchObject([
    { name: "Huge", status: "failed", problem: expect.stringMatching(/tried 3 times/) },
    { name: "Algebra", status: "ready" },
  ]);
  expect((await app.saved(source)).passages).toEqual([]);
});

test("another owner can neither see, add nor replace Sources", async () => {
  const app = learnerApp();
  const { project, source } = await app.startProject(bytes("Notes"));
  await app.settled(project);
  const file = await app.upload(onePage());
  const other = app.t.withIdentity({ subject: "other" });

  const noProject = { data: { code: "NO_PROJECT" } };
  await expect(other.query(api.sources.list, { project })).rejects.toMatchObject(noProject);
  await expect(
    other.mutation(api.sources.add, { project, file, fileName: "Mine.pdf" }),
  ).rejects.toMatchObject(noProject);
  await expect(other.mutation(api.sources.tryAgain, { source })).rejects.toMatchObject({
    data: { code: "NO_SOURCE" },
  });
});

test("a Source that was read can't be replaced", async () => {
  const app = learnerApp();
  const { project, source } = await app.startProject(onePage());
  await app.settled(project);

  await expect(app.learner.mutation(api.sources.tryAgain, { source })).rejects.toMatchObject({
    data: { code: "NOT_FAILED" },
  });
});
