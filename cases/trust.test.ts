import { expect, test } from "vitest";
import { PAIRS } from "./pairs";
import { gradings, judgeGrader } from "./trust";

/** What a grader that is always right says, except about these. */
function grades(wrongAbout: string[] = [], instead: boolean | null = null) {
  return Object.fromEntries(
    gradings().map(({ id, isSound }) => {
      const yes = wrongAbout.includes(id) ? (instead ?? !isSound) : isSound;
      return [id, { yes, why: `About ${id}.`, model: "exact-1" }];
    }),
  );
}
const some = (isSound: boolean, count: number) =>
  gradings().filter((one) => one.isSound === isSound).slice(0, count).map(({ id }) => id);

test("each pair is graded twice, the faulty and the sound reply", () => {
  expect(gradings()).toHaveLength(4 * PAIRS.length);
  expect(new Set(gradings().map(({ id }) => id)).size).toBe(56);
});

test.each<[missed: number, failed: number, isTrusted: boolean]>([
  [0, 0, true],
  [2, 3, true],
  [3, 0, false],
  [0, 4, false],
])("a grader that misses %i faults and fails %i sound replies", (missed, failed, isTrusted) => {
  const verdict = judgeGrader(grades([...some(false, missed), ...some(true, failed)]));
  expect(verdict.isTrusted).toBe(isTrusted);
  expect(verdict.text).toContain(`caught ${28 - missed} of 28 planted faults`);
  expect(verdict.text).toContain(`failed ${failed} of 28 sound replies`);
});

test("shows each grading that was wrong", () => {
  const [id] = some(false, 1);
  const { text } = judgeGrader(grades([id!]));
  expect(text).toContain(`About ${id}.`);
  expect(text.match(/About/g)).toHaveLength(1);
});

test("no verdict catches no fault and passes no sound reply", () => {
  const all = grades();
  const silent = Object.fromEntries(Object.entries(all).map(([id, one]) => [id, { ...one, yes: null }]));
  const { text } = judgeGrader(silent);
  expect(text).toContain("caught 0 of 28");
  expect(text).toContain("failed 28 of 28");
});

test("an unfinished try trusts nobody", () => {
  const { [gradings()[0]!.id]: _first, ...rest } = grades();
  expect(judgeGrader(rest).isTrusted).toBe(false);
});
