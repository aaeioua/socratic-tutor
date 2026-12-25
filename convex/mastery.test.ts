import { describe, expect, test } from "vitest";
import { standingFrom } from "./mastery";
import type { Logged } from "./mastery";

const pass = (part: string): Logged => ({ part, kind: "right", outcome: "pass" });
const miss = (part: string): Logged => ({ part, kind: "wrong", outcome: "miss" });
const uncounted = (part: string, kind: Logged["kind"] = "partial"): Logged => ({ part, kind, outcome: "not_counted" });

/** Where a Concept with Parts a and b stands after these results. */
const after = (...results: Logged[]) => standingFrom(["a", "b"], results);
const statuses = (...results: Logged[]) => results.map((_, i) => after(...results.slice(0, i + 1)).status);

const MASTERED = [pass("a"), pass("b"), pass("a")];

test("a Concept without results isn't started", () => {
  expect(after()).toEqual({
    status: "not_started",
    estimate: 0.2,
    parts: [{ id: "a", state: "untouched" }, { id: "b", state: "untouched" }],
    asked: [],
  });
});

test("one, two and three passes give 0.58, 0.87 and 0.97", () => {
  expect(after(pass("a")).estimate).toBeCloseTo(0.58, 2);
  expect(after(pass("a"), pass("b")).estimate).toBeCloseTo(0.87, 2);
  expect(after(...MASTERED).estimate).toBeCloseTo(0.97, 2);
});

test("a miss lowers the estimate", () => {
  // Bayes: 0.2 * 0.1 / (0.2 * 0.1 + 0.8 * 0.8) = 1/33, and then a tenth of the way to 1.
  expect(after(miss("a")).estimate).toBeCloseTo(1 / 33 + 32 / 330, 10);
});

test("what isn't counted leaves the estimate alone, but a Concept is learning from its first result", () => {
  expect(after(uncounted("a"))).toMatchObject({ status: "learning", estimate: 0.2 });
  expect(after(miss("a")).status).toBe("learning");
  expect(after(pass("a"), uncounted("a")).estimate).toBe(after(pass("a")).estimate);
});

describe("mastered", () => {
  test("needs 0.95 and a pass on every Part", () => {
    expect(statuses(...MASTERED)).toEqual(["learning", "learning", "mastered"]);
    expect(statuses(pass("a"), pass("a"), pass("a"), pass("a"), pass("b"))).toEqual([
      "learning", "learning", "learning", "learning", "mastered",
    ]);
  });

  test("isn't taken away by a pass or by what isn't counted", () => {
    expect(statuses(...MASTERED, pass("b"), uncounted("a"), pass("a")).slice(2)).toEqual(Array(4).fill("mastered"));
  });

  test("is lost by a miss until that Part is passed again", () => {
    // So sure that one miss leaves the estimate above 0.95.
    const sure = [...MASTERED, ...Array<Logged>(6).fill(pass("a"))];
    expect(after(...sure, miss("b")).estimate).toBeGreaterThan(0.95);
    expect(statuses(...sure, miss("b"), pass("a"), pass("b")).slice(-3)).toEqual(["learning", "learning", "mastered"]);
  });

  test("is lost by a miss until the estimate is back at 0.95", () => {
    // One pass makes up for one miss, but not for two in a row.
    expect(statuses(...MASTERED, miss("a"), pass("a")).slice(-2)).toEqual(["learning", "mastered"]);
    expect(statuses(...MASTERED, miss("a"), miss("a"), pass("a"), pass("a")).slice(-3)).toEqual([
      "learning", "learning", "mastered",
    ]);
  });
});

test("a Part's state is that of its own results", () => {
  const states = (...results: Logged[]) => after(...results).parts.map(({ state }) => state);
  expect(states(pass("a"), miss("b"))).toEqual(["passed", "shaky"]);
  expect(states(pass("a"), miss("a"))).toEqual(["shaky", "untouched"]);
  // What isn't counted takes no pass away.
  expect(states(pass("a"), uncounted("a"))).toEqual(["passed", "untouched"]);
  expect(states(uncounted("a", "wants_answer"), uncounted("b"))).toEqual(["shown", "shaky"]);
});

test("the Parts are known by when they were last asked about", () => {
  expect(after(pass("a"), miss("b"), uncounted("a")).asked).toEqual(["b", "a"]);
});

test("the same log always gives the same standing", () => {
  const log = [...MASTERED, miss("b"), uncounted("a"), pass("b")];
  const before = structuredClone(log);
  expect(after(...log)).toEqual(after(...log));
  expect(log).toEqual(before);
});
