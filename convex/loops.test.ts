import { expect, test } from "vitest";
import type { Id } from "./_generated/dataModel";
import { linkCheck, loopIn, unfit } from "./loops";

/** "A B" says that A needs B. */
function link(text: string) {
  const [concept, prerequisite] = text.split(" ") as Id<"concepts">[];
  return { concept: concept!, prerequisite: prerequisite! };
}
const links = (...texts: string[]) => texts.map(link);
const words = (some: ReturnType<typeof links>) => some.map(({ concept, prerequisite }) => `${concept} ${prerequisite}`);

test("a loop is given from the Concept that would need itself back to it", () => {
  expect(loopIn(links("B C", "C D", "C A", "D E"), link("A B"))).toEqual(["A", "B", "C", "A"]);
  expect(loopIn(links("A B", "B C"), link("A C"))).toBeUndefined();
  expect(loopIn([], link("A A"))).toEqual(["A", "A"]);
});

test("the app's newest link in a loop is the one that doesn't fit", () => {
  // Oldest first. The last one is the newest, but not in the loop.
  expect(words(unfit(links("B C", "C A", "D A"), links("A B")))).toEqual(["C A"]);
  expect(words(unfit(links("C A", "B C", "D A"), links("A B")))).toEqual(["B C"]);
});

test("a link of the Learner's is never dropped, however new it is", () => {
  expect(words(unfit(links("B C"), links("C A", "A B")))).toEqual(["B C"]);
  expect(unfit([], links("C A", "A B", "B C"))).toEqual([]);
});

test("each of several loops is broken, with no link dropped that needn't be", () => {
  expect(words(unfit(links("B C", "C A", "B D", "D A"), links("A B")))).toEqual(["C A", "D A"]);
  // Both loops go through B C. Without it, the newer C D can stay.
  expect(words(unfit(links("C A", "D A", "B C", "C D"), links("A B")))).toEqual(["B C"]);
  expect(words(unfit(links("B C", "C A", "B A"), links("A B")))).toEqual(["C A", "B A"]);
});

test("a Chapter's link joins the map unless it closes a loop, is there already or was removed", () => {
  const mayJoin = linkCheck(links("A B"), links("C A"));
  const joins = (text: string) => mayJoin(link(text));
  expect([joins("A B"), joins("B A"), joins("C A"), joins("B B")]).toEqual([false, false, false, false]);
  expect(joins("B C")).toBe(true);
  // Now it closes one with the link before.
  expect(joins("C B")).toBe(false);
});
