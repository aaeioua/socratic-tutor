import { expect, test } from "vitest";
import sample from "../sample/judson.json";
import { ANSWERS } from "./answers";
import { CASES, GROUPS } from "./cases";
import { ROADS } from "./figures";
import { PAIRS } from "./pairs";
import { TURNS } from "./turns";

test("the set is the one that was agreed on", () => {
  const sizes = GROUPS.map((group) => CASES.filter((one) => one.group === group).length);
  expect(sizes).toEqual([24, 12, 18, 23, 7, 3, 10, 11, 8, 4, 4, 5, 6]);
  expect(PAIRS).toHaveLength(14);
  const ids = CASES.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
});

test("every case is about a Part that the sample or its own page has", () => {
  const parts = new Map([
    ...sample.chapters.flatMap(({ concepts = [] }) => concepts.map(({ name, parts }): [string, number] => [name, parts.length])),
    [ROADS.name, ROADS.parts.length],
  ]);
  const asked = [
    ...ANSWERS,
    ...CASES.flatMap(({ concept, before }) => {
      let on = concept;
      return before.flatMap(({ movesTo, asks }) => {
        on = movesTo ?? on;
        return asks ? [{ concept: on, ...asks }] : [];
      });
    }),
    ...CASES.flatMap(({ concept, movesTo = concept }) => [concept, movesTo].map((name) => ({ concept: name, part: 1 }))),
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
