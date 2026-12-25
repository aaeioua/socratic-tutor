// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import fs from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import { makePdf } from "../tests/pdf";
import type { PdfPage } from "../tests/pdf";
import sample from "../sample/judson.json";
import { api, internal } from "./_generated/api";
import schema from "./schema";

// Finding the Chapters of what was read: there are none.
vi.stubGlobal("fetch", fakeFetch(() => ['{"entries": []}']));

/** A Source of one page, and where on it words are highlighted. */
async function pageOf(page: PdfPage, options?: Parameters<typeof makePdf>[1]) {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob([makePdf([page], options)])));
  const { project, source } = await learner.mutation(api.projects.create, { file, fileName: "Algebra.pdf" });
  await vi.waitFor(async () => {
    expect(await learner.query(api.sources.list, { project })).toMatchObject([{ status: "ready" }]);
  }, 4000);

  const boxes = (words: string, n = 1) => learner.query(api.pages.highlight, { source, n, words });

  return {
    boxes,
    /** As the vision model reads the page. */
    reads: (text: string) =>
      t.run(async (ctx) => {
        const [page] = await ctx.db.query("pages").collect();
        await ctx.db.patch(page!._id, { vision: { text, model: "fake-1" }, status: "read" });
      }),
    /** As LiteParse reads the page, if that isn't how the PDF has it. */
    parses: (text: string) =>
      t.run(async (ctx) => {
        const [page] = await ctx.db.query("pages").collect();
        await ctx.db.patch(page!._id, { text });
      }),
    /** Which of the page's pieces of text are highlighted, by where their left edge and foot are. */
    async highlighted(words: string, n = 1) {
      return (await boxes(words, n)).map(({ x, y, width, height }) => {
        const piece = page.find((one) => Math.abs(one.x - x) < 2 && one.y > y && one.y < y + height);
        expect(width).toBeGreaterThan(5);
        return piece?.text;
      });
    },
  };
}

const LINES: PdfPage = [
  { text: "Let G be a group and H a subgroup of it.", x: 72, y: 100 },
  { text: "The left cosets of H in G are all of the", x: 72, y: 112 },
  { text: "same size, so the order of every sub-", x: 72, y: 124 },
  { text: "group divides the order of the group.", x: 72, y: 136 },
];

test.each([
  ["in one line", "left cosets of H in G", [1]],
  ["over a line break", "are all of the same size", [1, 2]],
  ["over a hyphen", "order of every subgroup divides", [2, 3]],
])("the words of a Citation are found %s", async (_where, words, lines) => {
  const page = await pageOf(LINES);
  expect(await page.highlighted(words)).toEqual(lines.map((i) => LINES[i]!.text));
});

/** A page in two columns, eight lines each. */
const [LEFT, RIGHT] = [
  [
    "A function between two groups is called",
    "a homomorphism if it keeps products as",
    "they are. Its kernel holds each element",
    "that goes to the identity, and is itself",
    "a subgroup. Every kernel is normal, as",
    "we show below, and every normal subgroup",
    "is the kernel of some homomorphism from",
    "the group onto the quotient, so the two",
  ],
  [
    "notions agree. This is why quotients are",
    "useful when a large group is studied by",
    "its smaller images. An image forgets the",
    "kernel but nothing else, which the first",
    "isomorphism theorem makes precise. Take",
    "the integers and send each of them to",
    "its remainder. The kernel then holds the",
    "multiples, and the image is cyclic.",
  ],
].map((lines, column) => lines.map((text, i) => ({ text, x: 60 + column * 260, y: 100 + i * 12 }))) as [PdfPage, PdfPage];

test("words that go on in the next column are found in both", async () => {
  const page = await pageOf([...LEFT, ...RIGHT]);
  expect(await page.highlighted("the quotient, so the two notions agree")).toEqual([LEFT[7]!.text, RIGHT[0]!.text]);
  expect(await page.highlighted("the first isomorphism theorem")).toEqual([RIGHT[3]!.text, RIGHT[4]!.text]);
});

test("a line that both columns have is taken from the right one", async () => {
  const same = "the order of the group";
  const left = LEFT.map((line, i) => (i === 6 ? { ...line, text: same } : line));
  const right = RIGHT.map((line, i) => (i === 1 ? { ...line, text: same } : line));
  const page = await pageOf([...left, ...right]);
  const marks = async (words: string) => (await page.boxes(words)).map(({ x, y }) => [x < 300 ? "left" : "right", Math.round((y - 90) / 12)]);
  expect(await marks("every normal subgroup the order of the group the group onto")).toEqual([["left", 5], ["left", 6], ["left", 7]]);
  expect(await marks("why quotients are the order of the group its smaller")).toEqual([["right", 0], ["right", 1], ["right", 2]]);
});

test("the hidden text of a scan has places too", async () => {
  const page = await pageOf(LINES, { scan: true });
  expect(await page.highlighted("are all of the same size")).toEqual([LINES[1]!.text, LINES[2]!.text]);
});

test("a short piece isn't taken for the same letters elsewhere", async () => {
  // As around a formula.
  const row = [
    { text: "Every coset", x: 72, y: 100 },
    { text: "of", x: 172, y: 100 },
    { text: "the subgroup has as many elements", x: 222, y: 100 },
    { text: "The index is the number", x: 72, y: 130 },
    { text: "of", x: 222, y: 130 },
    { text: "cosets that there are", x: 262, y: 130 },
  ];
  const page = await pageOf(row);
  expect(await page.highlighted("is the number of cosets")).toEqual(row.slice(3).map(({ text }) => text));
});

test("a long line isn't taken for the same letters over a line break", async () => {
  const lines = [
    { text: "Let t be a product of disjoint", x: 72, y: 100 },
    { text: "cycles that fix a point.", x: 72, y: 112 },
    { text: "In the second case s is also", x: 72, y: 150 },
    { text: "a product of disjoint cycles that fix", x: 72, y: 162 },
    { text: "nothing at all.", x: 72, y: 174 },
  ];
  const page = await pageOf(lines);
  expect(await page.highlighted("a product of disjoint cycles")).toEqual([lines[0]!.text, lines[1]!.text]);
});

test("the rest of the paragraph is highlighted if the line has signs that LiteParse wrote in another way", async () => {
  const page = await pageOf(LINES);
  await page.parses(LINES.map(({ text }) => text.replace("same size", "same &quot;size&quot;")).join("\n"));
  expect(await page.highlighted("so the order of every")).toEqual([0, 1, 3].map((i) => LINES[i]!.text));
});

describe("if the vision model corrected a misprint in the words", () => {
  const MISPRINTED = [
    { text: "Every subgroup of a cyclic group is itself", x: 72, y: 100 },
    { text: "cyclic, as the division algorithm shows.", x: 72, y: 112 },
    { text: "Let G be a finite gronp and let H be one", x: 72, y: 150 },
    { text: "of its subgronps. Then the order of H", x: 72, y: 162 },
    { text: "divides the order of the whole group.", x: 72, y: 174 },
    { text: "The converse is false, since a group of", x: 72, y: 212 },
    { text: "order twelve can lack a subgroup of six.", x: 72, y: 224 },
  ];
  const READ = [
    "Every subgroup of a cyclic group is itself cyclic, as the division algorithm shows.",
    "Let $G$ be a finite group and let $H$ be one of its subgroups. Then the order of $H$ divides the order of the whole group.",
    "The converse is false, since a group of order twelve can lack a subgroup of six.",
  ].join("\n\n");

  test("the paragraph is highlighted", async () => {
    const page = await pageOf(MISPRINTED);
    await page.reads(READ);
    expect(await page.highlighted("let H be one of its subgroups")).toEqual(MISPRINTED.slice(2, 5).map(({ text }) => text));
    // These are printed as they were read.
    expect(await page.highlighted("order of the whole group")).toEqual([MISPRINTED[4]!.text]);
  });

  test("nothing is highlighted if the page's own text is junk", async () => {
    const page = await pageOf([
      { text: "Lct Gbc afinitc gronp anb lct Hbc onc", x: 72, y: 100 },
      { text: "ot its snbgronps Thcn tbc orbcr ot H", x: 72, y: 112 },
    ]);
    await page.reads(READ);
    expect(await page.highlighted("let H be one of its subgroups")).toEqual([]);
  });
});

test("nothing is highlighted if the words aren't on the page, or there is no such page", async () => {
  const page = await pageOf(LINES);
  await page.reads("The left cosets of $H$ in $G$ are all of the same size.");
  expect(await page.highlighted("words that nobody printed here")).toEqual([]);
  expect(await page.highlighted("")).toEqual([]);
  expect(await page.highlighted("left cosets of H in G", 2)).toEqual([]);
});

test("the sample's pages have places for what its Concepts quote", async () => {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob([fs.readFileSync("sample/judson.pdf")])));
  // As the command does, which can only hand over plain JSON.
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  const source = await t.mutation(internal.sample.load, { file, ...data });
  await t.action(internal.readText.placeSample, { file, source });

  const quotes = data.chapters.flatMap(({ concepts = [] }) => concepts);
  expect(quotes).toHaveLength(23);
  const without: string[] = [];
  for (const { page, words } of quotes) {
    const lines = await learner.query(api.pages.highlight, { source, n: page!, words });
    if (lines.length === 0) without.push(words);
  }
  expect(without).toEqual([]);
});
