import { describe, expect, test } from "vitest";
import { standingFrom } from "./mastery";
import type { Correction, Logged } from "./mastery";

const pass = (part: string): Logged => ({ part, kind: "right", outcome: "pass" });
const miss = (part: string): Logged => ({ part, kind: "wrong", outcome: "miss" });
const uncounted = (part: string, kind: Logged["kind"] = "partial"): Logged => ({ part, kind, outcome: "not_counted" });

const KNOWN: Correction = { says: "i_know_this", parts: ["a", "b"] };
const NOT_KNOWN: Correction = { says: "i_dont_know_this", parts: ["a", "b"] };

/** Where a Concept with Parts a and b stands after this log. */
const after = (...log: (Logged | Correction)[]) => standingFrom(["a", "b"], log);
const statuses = (...log: (Logged | Correction)[]) => log.map((_, i) => after(...log.slice(0, i + 1)).status);

const MASTERED = [pass("a"), pass("b"), pass("a")];

test("a Concept without results isn't started", () => {
  expect(after()).toEqual({
    status: "not_started",
    estimate: 0.2,
    parts: [{ id: "a", state: "untouched" }, { id: "b", state: "untouched" }],
    asked: [],
    onWord: [],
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

describe("I know this", () => {
  test("masters a Concept without an answer, on the Learner's word", () => {
    expect(after(KNOWN)).toMatchObject({
      status: "mastered",
      estimate: 0.95,
      parts: [{ id: "a", state: "passed" }, { id: "b", state: "passed" }],
      onWord: ["a", "b"],
    });
  });

  test("overrides every result before it", () => {
    const { asked: _, ...known } = after(KNOWN);
    expect(after(miss("a"), miss("b"), miss("a"), KNOWN)).toMatchObject(known);
    expect(after(...MASTERED, KNOWN)).toMatchObject(known);
  });

  test("doesn't override a later miss, which reopens the Concept until it is made up for", () => {
    const { status, parts, onWord } = after(pass("a"), KNOWN, miss("a"));
    expect(status).toBe("learning");
    expect(parts.map(({ state }) => state)).toEqual(["shaky", "passed"]);
    expect(onWord).toEqual(["b"]);
    expect(statuses(KNOWN, miss("a"), pass("a"), pass("a"))).toEqual(["mastered", "learning", "learning", "mastered"]);
  });

  test("stands through later passes and what isn't counted, and a pass takes the place of the word", () => {
    const log = [KNOWN, uncounted("b"), pass("a")];
    expect(statuses(...log)).toEqual(["mastered", "mastered", "mastered"]);
    expect(after(...log).onWord).toEqual(["b"]);
    expect(after(...log, pass("b")).onWord).toEqual([]);
  });

  test("covers only the Parts that it names", () => {
    const { status, parts, onWord } = standingFrom(["a", "b", "new"], [pass("a"), { ...KNOWN, parts: ["a", "b", "gone"] }]);
    expect(status).toBe("learning");
    expect(parts.map(({ state }) => state)).toEqual(["passed", "passed", "untouched"]);
    expect(onWord).toEqual(["a", "b"]);
  });

  test("puts a Part that was never asked about before those that were", () => {
    expect(after(KNOWN, miss("a"), pass("a")).asked).toEqual(["b", "a"]);
  });
});

describe("I don't know this", () => {
  test("starts the Concept again from nothing", () => {
    expect(after(...MASTERED, NOT_KNOWN)).toEqual(after());
    expect(after(KNOWN, NOT_KNOWN)).toEqual(after());
  });

  test("leaves only later answers to count", () => {
    expect(after(...MASTERED, NOT_KNOWN, pass("a"))).toEqual(after(pass("a")));
    expect(statuses(...MASTERED, NOT_KNOWN, ...MASTERED).slice(3)).toEqual([
      "not_started", "learning", "learning", "mastered",
    ]);
  });

  test("is itself overridden by a later word", () => {
    expect(after(NOT_KNOWN, KNOWN).status).toBe("mastered");
  });
});

test("the same log always gives the same standing", () => {
  const log = [...MASTERED, miss("b"), KNOWN, uncounted("a"), miss("b"), NOT_KNOWN, pass("b")];
  const before = structuredClone(log);
  expect(after(...log)).toEqual(after(...log));
  expect(log).toEqual(before);
});
