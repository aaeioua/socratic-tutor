import { expect, test } from "vitest";
import sample from "../sample/judson.json";
import { ANSWERS } from "./answers";
import { PAIRS } from "./pairs";
import { TURNS } from "./turns";

test("the set is the one that was agreed on", () => {
  expect(ANSWERS.filter(({ isRight }) => !isRight)).toHaveLength(24);
  expect(ANSWERS.filter(({ isRight }) => isRight)).toHaveLength(12);
  expect(TURNS).toHaveLength(12);
  expect(PAIRS).toHaveLength(14);
  const ids = [...ANSWERS, ...TURNS].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
});

test("every case is about a Part that the sample has", () => {
  const parts = new Map(
    sample.chapters.flatMap(({ concepts = [] }) => concepts.map(({ name, parts }) => [name, parts.length])),
  );
  const asked = [
    ...ANSWERS,
    ...TURNS.flatMap(({ concept, before }) => before.flatMap(({ asks }) => (asks ? [{ concept, ...asks }] : []))),
  ];
  expect(asked.filter(({ concept, part }) => part < 1 || part > (parts.get(concept) ?? 0))).toEqual([]);
});

test("what is quoted from the book is on the page it is said to be on", () => {
  const cited = [...JSON.stringify([ANSWERS, TURNS, PAIRS]).matchAll(/\[p\. (\w+) \\"(.*?)\\"\]/g)].map(
    ([, page, words]) => ({ page: page!, words: words! }),
  );
  const passages = PAIRS.flatMap(({ book }) => (book ? [book] : []));
  expect([cited.length, passages.length]).toEqual([4, 2]);
  const missing = [...cited, ...passages].filter(({ page, words }) => {
    const { text } = sample.pages.find(({ printed }) => printed === page)!;
    return !bare(text).includes(bare(words));
  });
  expect(missing).toEqual([]);
});

/** Without the marks that the page's text has for bold words and formulas. */
function bare(text: string) {
  return text.replaceAll(/[$*\s]/g, "");
}
