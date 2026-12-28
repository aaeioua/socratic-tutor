// @vitest-environment node
// Where the book has a mark beside its text because a Concept is introduced there.
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import fs from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import sample from "../sample/judson.json";
import { again, concept, definition, finds, group, learnerApp, outline, pageText, partsFor, subgroup, wordsOn } from "../tests/chapterBook";
import { makeEpub } from "../tests/epub";
import { makePdf } from "../tests/pdf";
import type { PdfPage } from "../tests/pdf";
import { articlePage, openSite } from "../tests/site";
import { chaptersAt, textApp } from "../tests/textApp";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { dayIn, nextReview } from "./reviewDates";
import schema from "./schema";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = ReturnType<typeof learnerApp>;
const marksOn = ({ learner }: Pick<App, "learner">, source: Id<"sources">, first: number, last = first) =>
  learner.query(api.marks.list, { source, first, last });

/** The foot of the line of a page that has these words. */
const footOf = (page: number, words: string) => pageText(page).find(({ text }) => text.includes(words))!.y;

test("a mark stands beside the line of the page where a Concept is introduced", async () => {
  const app = learnerApp();
  const { rings, source } = await app.withBook();
  app.answerWith(finds([concept("c1", "Rings", 5), { ...definition, id: "c2", name: "Units", pages: [5], quote: wordsOn(5, 40) }]), partsFor(2));
  await app.reaches(await app.start(rings), "found");

  const marks = await marksOn(app, source, 5);
  expect(marks).toMatchObject([{ name: "Rings", status: "not_started", page: 5 }, { name: "Units", status: "not_started", page: 5 }]);
  for (const [i, first] of ["p5w11", "p5w40"].entries()) {
    const { y, height } = marks[i]!.line!;
    expect(y).toBeLessThan(footOf(5, first));
    expect(y + height).toBeGreaterThanOrEqual(footOf(5, first));
    expect(height).toBeLessThan(20);
  }
  expect(await marksOn(app, source, 6)).toEqual([]);
});

/** The book with one Concept, by its quote, from these pages, of which the vision model has read some before. */
async function withQuote(quote: string, own: Record<number, PdfPage>, visions: Record<number, string> = {}) {
  const app = learnerApp();
  const pdf = makePdf(Array.from({ length: 12 }, (_, i) => own[i + 1] ?? pageText(i + 1)), { outline });
  const added = await app.withBook(pdf);
  /** What the pages' texts are from now on. */
  const reads = (n: number, texts: Partial<Pick<Doc<"pages">, "text" | "earlier">> & { vision: string }) =>
    app.t.run(async (ctx) => {
      const page = (await ctx.db.query("pages").collect()).find((one) => one.source === added.source && one.n === n)!;
      await ctx.db.patch(page._id, { ...texts, vision: { text: texts.vision, model: "fake-1" }, status: "read" });
    });
  for (const [n, vision] of Object.entries(visions)) await reads(Number(n), { vision });
  app.answerWith(finds([{ ...definition, pages: [5], quote }]), partsFor(1));
  await app.reaches(await app.start(added.rings), "found");
  return { ...app, ...added, reads };
}

const LINES: PdfPage = [
  { text: "Rings and their first properties", x: 72, y: 80 },
  { text: "We have seen groups, which have one operation only.", x: 72, y: 100 },
  { text: "A ring is an abelian group with a second operatlon", x: 72, y: 112 },
  { text: "that is associative and distributes over the first.", x: 72, y: 124 },
  { text: "Every field is a ring, and so are the integers.", x: 72, y: 136 },
];
const READ = LINES.map(({ text }) => text).join("\n");
const CORRECTED = READ.replace("operatlon", "operation");

/** The line that a mark stands beside, by its foot. */
const besideLine = (mark?: { line?: { y: number; height: number } }) =>
  LINES.find(({ y }) => mark?.line && mark.line.y < y && y <= mark.line.y + mark.line.height)?.y;

test("words that the vision model corrected have their mark beside the same line", async () => {
  const app = await withQuote("a second operatlon that is associative", { 5: LINES });
  await app.reads(5, { vision: CORRECTED });
  const [mark] = await marksOn(app, app.source, 5);
  expect(besideLine(mark)).toBe(112);
  // And in the page's text, which has them otherwise.
  expect(mark!.shown!.words).toMatch(/second operation\s+that is associative/);
});

test("words of the vision model's have their mark where LiteParse has others", async () => {
  const misprinted = LINES.map((line) => ({ ...line, text: line.text.replace("associative and distributes", "assoclatlve and dlstrlbutes") }));
  const app = await withQuote("associative and distributes over the first", { 5: misprinted }, { 5: READ });
  const [mark] = await marksOn(app, app.source, 5);
  expect(besideLine(mark)).toBe(124);
  expect(mark!.shown).toEqual({ words: "associative and distributes over the first", isAtEnd: false });
});

test("where LiteParse has the very words, the mark is beside them, whatever the vision model has around them", async () => {
  // Without a sign that the vision model writes as LaTeX, the words seem to begin a letter sooner.
  const lines: PdfPage = [
    { text: "Rings and their first properties", x: 72, y: 80 },
    { text: "Each such group is the kernel of a homomorphism x", x: 72, y: 100 },
    { text: "A normal subgroup is one that conjugation leaves alone.", x: 72, y: 112 },
    { text: "A normal subgroup of a simple group is trivial or all of it.", x: 72, y: 124 },
  ];
  const vision = lines.map(({ text }) => text.replace("homomorphism x", String.raw`homomorphism $\phi$`)).join("\n");
  const app = await withQuote("A normal subgroup is one that conjugation", { 5: lines }, { 5: vision });
  const { y, height } = (await marksOn(app, app.source, 5))[0]!.line!;
  expect(y).toBeGreaterThan(100);
  expect(y + height).toBeGreaterThanOrEqual(112);
});

test("on a page with little that both have right, the mark is beside the line that is most like the words", async () => {
  // Specks between the words, as in a bad scan, leave too few letters in a row to tell the place by.
  const junk = LINES.map((line) => ({ ...line, text: line.text.replaceAll(" ", " x ") }));
  const app = await withQuote("associative and distributes over the first", { 5: junk }, { 5: READ });
  expect(besideLine((await marksOn(app, app.source, 5))[0])).toBe(124);
});

test("words from before a page was read again keep their mark", async () => {
  const printed = LINES.map((line) => ({ ...line, text: line.text.replace("operatlon", "operation") }));
  const app = await withQuote("a second operatlon that is associative", { 5: printed }, { 5: READ });
  await app.reads(5, { vision: CORRECTED, earlier: [READ] });
  const [mark] = await marksOn(app, app.source, 5);
  expect(besideLine(mark)).toBe(112);
  expect(mark!.shown!.words).toMatch(/second operation\s+that is associative/);
});

test("words that run on to the next page have one mark, at the end of the page where they begin", async () => {
  const start: PdfPage = [...LINES, { text: "The integers are the first example of all.", x: 72, y: 148 }, { text: "An ideal of a ring is", x: 72, y: 160 }];
  const end: PdfPage = [{ text: "a subgroup that absorbs products from all of the ring.", x: 72, y: 80 }, { text: "It takes the place of a normal subgroup here.", x: 72, y: 92 }];
  const app = await withQuote("is a subgroup that absorbs products", { 5: start, 6: end });
  const marks = await marksOn(app, app.source, 5, 6);
  expect(marks).toMatchObject([{ page: 5, shown: { words: "is", isAtEnd: true } }]);
  expect(marks[0]!.line!.y).toBeGreaterThan(148);
});

test("a quote that isn't found has no mark, nor has one whose words are gone", async () => {
  const nowhere = await withQuote("words that no page of it has", { 5: LINES });
  expect(await nowhere.concepts(nowhere.project)).toHaveLength(1);
  expect(await marksOn(nowhere, nowhere.source, 1, 12)).toEqual([]);

  const gone = await withQuote("so are the integers", { 5: LINES });
  await gone.reads(5, { text: "Something else is written here.", vision: "Something else is written here." });
  expect(await marksOn(gone, gone.source, 1, 12)).toEqual([]);
});

/** Two Chapters, the second of which teaches the first one's Concept again. */
async function withMatch() {
  const app = learnerApp();
  const { groups, rings, source, project } = await app.withBook();
  app.answerWith(finds([group, subgroup]), partsFor(2), finds([concept("c1", "Rings", 6)], [], [], { matched: [again("Groups", 5)] }), partsFor(1));
  await app.reaches(await app.start(groups), "found");
  await app.reaches(await app.start(rings), "found");
  const idOf = async (name: string) => (await app.concepts(project)).find((one) => one.name === name)!._id;
  const marks = async () => (await marksOn(app, source, 1, 12)).map(({ name, page }) => [name, page]);
  return { ...app, project, source, idOf, marks };
}

test("a matched Concept has a mark in each Chapter, and one of another book has none here", async () => {
  const app = await withMatch();
  expect(await app.marks()).toEqual([["Groups", 1], ["Groups", 5], ["Subgroups", 3], ["Rings", 6]]);
  const other = await app.addBook(app.project);
  expect(await marksOn(app, other.source, 1, 12)).toEqual([]);
  // Only of the pages that were asked for.
  expect(await marksOn(app, app.source, 2, 4)).toMatchObject([{ name: "Subgroups" }]);
});

test("the marks follow the Learner's word, a merge, a deletion and its undoing", async () => {
  const app = await withMatch();
  const { conceptEdits, learnerModel } = api;
  const subgroups = await app.idOf("Subgroups");
  await app.learner.mutation(learnerModel.correct, { concept: subgroups, says: "i_know_this" });
  const [mark] = await marksOn(app, app.source, 3);
  expect(mark).toMatchObject({ status: "mastered" });
  const today = dayIn("UTC")(Date.now());
  expect(nextReview(mark!.reviewDates, today)).toBe(today + 90);
  expect(nextReview(mark!.reviewDates, today + 90)).toBe("due");

  const groups = await app.idOf("Groups");
  await app.learner.mutation(conceptEdits.merge, { concept: groups, other: subgroups, pairs: [] });
  expect(await app.marks()).toEqual([["Groups", 1], ["Groups", 5], ["Groups", 3], ["Rings", 6]]);
  await app.learner.mutation(conceptEdits.remove, { concept: groups });
  expect(await app.marks()).toEqual([["Rings", 6]]);
});

test("two that were merged and had the same quote have one mark there", async () => {
  const app = learnerApp();
  const { rings, source } = await app.withBook();
  app.answerWith(finds([concept("c1", "Rings", 5), concept("c2", "Ring", 5)]), partsFor(2));
  await app.reaches(await app.start(rings), "found");
  const marks = await marksOn(app, source, 5);
  expect(marks).toHaveLength(2);
  await app.learner.mutation(api.conceptEdits.merge, { concept: marks[0]!.concept, other: marks[1]!.concept, pairs: [] });
  expect(await marksOn(app, source, 5)).toHaveLength(1);
});

test.each([
  ["Notes.md", "# Rings\n\nWe begin.\n\nA ring has **two** operations.\n"],
  ["Notes.txt", "Rings\n\nWe begin.\n\nA ring has two operations.\n"],
  ["Rings.epub", makeEpub({ pages: { "a.xhtml": "<h1>Rings</h1><p>We begin.</p><p>A ring has <b>two</b> operations.</p>" } })],
])("the marks of %s say which words to look for in which piece", async (fileName, content) => {
  const app = textApp();
  app.answerWith(chaptersAt(0));
  const { project, source } = await app.start(content, fileName);
  await app.read(project);
  const [chapter] = await app.chapters(source);
  app.answerWith(finds([{ ...definition, section: "", pages: [], quote: "a ring has two operations" }]), partsFor(1));
  await app.reaches(await app.learner.mutation(api.chapters.start, { chapter: chapter!._id }), "found");

  const [mark, ...others] = await marksOn(app, source, 1, 40);
  expect(others).toEqual([]);
  expect(mark).toMatchObject({ name: "Rings", shown: { isAtEnd: false } });
  expect(mark!.line).toBeUndefined();
  const [piece] = await app.learner.query(api.textBook.pieces, { source, first: mark!.page, last: mark!.page });
  expect(piece!.text).toContain(mark!.shown!.words);
  expect(mark!.shown!.words.replaceAll("*", "")).toBe("A ring has two operations");
});

test("a scan's marks stand beside its lines too", async () => {
  const app = learnerApp();
  const pages = Array.from({ length: 12 }, (_, i) => (i === 4 ? LINES : pageText(i + 1)));
  const { rings, source } = await app.withBook(makePdf(pages, { outline, scan: true }));
  app.answerWith(finds([{ ...definition, pages: [5], quote: "Every field is a ring" }]), partsFor(1));
  await app.reaches(await app.start(rings), "found");
  expect(besideLine((await marksOn(app, source, 5))[0])).toBe(136);
});

test("every Concept of a real book has its mark, beside the page and in its text", async () => {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob([fs.readFileSync("sample/judson.pdf")])));
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  const source = await t.mutation(internal.sample.load, { file, ...data });
  await t.action(internal.readText.placeSample, { file, source });
  const marks = await marksOn({ learner }, source, 1, 31);
  expect(new Set(marks.map(({ concept }) => concept)).size).toBe(23);
  expect(marks.filter(({ shown, line }) => !shown || !line)).toEqual([]);
});

test("a web page's marks say which words to look for", async () => {
  const site = await openSite({ "/page": articlePage("<h2>Rings</h2><p>A ring has <b>two</b> operations.</p>") });
  try {
    const app = textApp();
    app.answerWith(chaptersAt(0));
    const sent = await app.learner.action(api.webPages.save, { address: "http://maths.example/page" });
    const { project, source } = await app.learner.mutation(api.projects.create, sent);
    await app.read(project);
    const [chapter] = await app.chapters(source);
    app.answerWith(finds([{ ...definition, section: "", pages: [], quote: "a ring has two operations" }]), partsFor(1));
    await app.reaches(await app.learner.mutation(api.chapters.start, { chapter: chapter!._id }), "found");
    expect(await marksOn(app, source, 1, 40)).toMatchObject([{ name: "Rings", shown: { words: expect.stringMatching(/^A ring has \W*two\W* operations$/) } }]);
  } finally {
    site.close();
  }
});

test("nobody but the Learner sees the marks", async () => {
  const app = learnerApp();
  const { source } = await app.withBook();
  await expect(marksOn({ learner: app.t.withIdentity({ subject: "stranger" }) }, source, 1)).rejects.toThrow("NO_SOURCE");
  await expect(app.t.query(api.marks.list, { source, first: 1, last: 1 })).rejects.toThrow("NOT_SIGNED_IN");
});
