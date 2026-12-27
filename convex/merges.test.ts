// What a merge makes of two Concepts' logs. What the Learner sees of one is in mergedConcepts.test.ts.
import { describe, expect, test } from "vitest";
import { countingOf } from "./edits";
import type { Change } from "./edits";
import { standingFrom } from "./mastery";
import type { Correction, Logged } from "./mastery";
import type { Id } from "./_generated/dataModel";
import { reviewDatesFrom, startOfDay } from "./reviewDates";

const id = (text: string) => text as Id<"concepts">;
const [KEPT, OTHER, THIRD] = [id("kept"), id("other"), id("third")];
type Entry = Logged | Correction;
const pass = (part: string): Entry => ({ part, kind: "right", outcome: "pass" });
const miss = (part: string): Entry => ({ part, kind: "wrong", outcome: "miss" });
const says = (what: "i_know_this" | "i_dont_know_this", ...parts: string[]): Entry => ({ says: what, parts });
const named = (...ids: string[]) => ids.map((id) => ({ id, text: id }));

type Step = { concept: Id<"concepts">; day: number } & ({ entry: Entry } | { change: Change });
const on = (concept: Id<"concepts">, day: number, entry: Entry): Step => ({ concept, day, entry });
const merge = (day: number, other: Id<"concepts">, parts: string[], pairs: Record<string, string>, into = KEPT): Step => ({
  concept: into,
  day,
  change: {
    does: "merge", other, name: "Other", parts: named(...parts), dropped: [],
    pairs: Object.entries(pairs).map(([part, same]) => ({ part, same })),
  },
});

/** What the Concept that has these Parts now goes by, after all of this in the order of its days. */
function counting(parts: string[], steps: Step[], concept = KEPT) {
  const log = steps
    .toSorted((a, b) => a.day - b.day)
    .map((step, i) => {
      const about = { _id: `${i}`, concept: step.concept, at: startOfDay(step.day) };
      if ("change" in step) return { ...about, type: "edit" as const, change: step.change };
      return "says" in step.entry ? { ...about, type: "correction" as const, ...step.entry } : { ...about, type: "result" as const, ...step.entry };
    });
  return countingOf(concept, named(...parts), log);
}
const standing = (...args: Parameters<typeof counting>) => {
  const { parts, log } = counting(...args);
  return standingFrom(parts, log);
};
const dates = (...args: Parameters<typeof counting>) => {
  const { parts, log } = counting(...args);
  return reviewDatesFrom(parts, log, "UTC");
};
const one = (parts: string[], ...log: Entry[]) => standingFrom(parts, log);

/** Every way to put two lists together that keeps the order of each: which places the first one takes. */
function* interleavings(first: number, second: number): Generator<boolean[]> {
  if (first + second === 0) yield [];
  if (first > 0) for (const rest of interleavings(first - 1, second)) yield [true, ...rest];
  if (second > 0) for (const rest of interleavings(first, second - 1)) yield [false, ...rest];
}

/** The runs of up to so many of these entries that end with the Concept mastered. */
function masteredRuns(parts: string[], entries: Entry[], longest: number) {
  let runs: Entry[][] = [[]];
  const mastered: Entry[][] = [];
  for (let n = 0; n < longest; n++) {
    runs = runs.flatMap((run) => entries.map((entry) => [...run, entry]));
    mastered.push(...runs.filter((run) => one(parts, ...run).status === "mastered"));
  }
  return mastered;
}

describe("two mastered Concepts stay mastered, whatever the order of their answers", () => {
  test.each<[string, Entry[], number, Record<string, string>]>([
    ["with the same Part", [pass("b"), miss("b")], 5, { b: "a" }],
    ["with a Part each", [pass("b"), miss("b")], 5, {}],
    ["also after the Learner's own word", [pass("b"), miss("b"), says("i_know_this", "b"), says("i_dont_know_this", "b")], 3, { b: "a" }],
    ["also after their word, with a Part each", [pass("b"), miss("b"), says("i_know_this", "b"), says("i_dont_know_this", "b")], 3, {}],
  ])("%s", (_, entries, longest, pairs) => {
    const theirs = masteredRuns(["b"], entries, longest);
    const own = theirs.map((run) => run.map((entry): Entry => ("says" in entry ? { ...entry, parts: ["a"] } : { ...entry, part: "a" })));
    expect(theirs.length).toBeGreaterThan(3);
    const parts = "b" in pairs ? ["a"] : ["a", "b"];
    const lost = [];
    for (const mine of own) {
      for (const other of theirs) {
        for (const order of interleavings(mine.length, other.length)) {
          let [i, j] = [0, 0];
          const steps = order.map((isMine, day) => (isMine ? on(KEPT, day, mine[i++]!) : on(OTHER, day, other[j++]!)));
          const { status, estimate } = standing(parts, [...steps, merge(99, OTHER, ["b"], pairs)]);
          if (status !== "mastered" || estimate < 0.95) lost.push({ mine, other, order });
        }
      }
    }
    expect(lost).toEqual([]);
  });

  test("also if the Learner's word on one leaves too little of what the other had shown", () => {
    const mine = [says("i_dont_know_this", "a"), pass("a"), pass("a"), pass("a")];
    const other = [...Array(8).fill(pass("b")), miss("b"), miss("b"), miss("b"), pass("b"), pass("b")];
    expect(one(["a"], ...mine).status).toBe("mastered");
    expect(one(["b"], ...other).status).toBe("mastered");
    const steps = [
      ...other.slice(0, 8).map((entry, i) => on(OTHER, i, entry)),
      ...mine.map((entry, i) => on(KEPT, 10 + i, entry)),
      ...other.slice(8).map((entry, i) => on(OTHER, 20 + i, entry)),
    ];
    expect(standing(["a", "b"], [...steps, merge(30, OTHER, ["b"], {})])).toMatchObject({ status: "mastered", estimate: 0.95 });
  });

  test("and are lost by a miss after it, as any other", () => {
    const steps = [0, 1, 2].flatMap((day) => [on(KEPT, day, pass("a")), on(OTHER, day, pass("b"))]);
    const merged = [...steps, merge(9, OTHER, ["b"], {})];
    expect(standing(["a", "b"], merged).status).toBe("mastered");
    expect(standing(["a", "b"], [...merged, on(OTHER, 10, miss("b"))]).status).toBe("learning");
  });
});

test("the answers to both are replayed as if they had been given to one Concept, and always give the same", () => {
  const steps = [
    on(KEPT, 1, pass("a")), on(OTHER, 2, miss("b")), on(KEPT, 3, pass("c")), on(OTHER, 4, pass("b")), on(OTHER, 5, pass("d")),
    merge(6, OTHER, ["b", "d"], { b: "a" }),
  ];
  const merged = standing(["a", "c", "d"], steps);
  expect(merged).toEqual(one(["a", "c", "d"], pass("a"), miss("a"), pass("c"), pass("a"), pass("d")));
  expect(standing(["a", "c", "d"], steps.toReversed())).toEqual(merged);
});

test("what is answered after a merge counts from there, on the Parts of both", () => {
  const steps = [on(KEPT, 1, pass("a")), merge(2, OTHER, ["b"], {}), on(OTHER, 3, pass("b")), on(KEPT, 4, pass("a"))];
  expect(standing(["a", "b"], steps)).toEqual(one(["a", "b"], pass("a"), pass("b"), pass("a")));
});

test("the Learner's word on one covers only the Parts that it had", () => {
  const known = [on(KEPT, 1, says("i_know_this", "a", "c"))];
  expect(standing(["a", "c", "d"], [...known, merge(2, OTHER, ["b", "d"], { b: "a" })])).toMatchObject({
    status: "learning", onWord: ["a", "c"], parts: [{ state: "passed" }, { state: "passed" }, { state: "untouched" }],
  });
  // Paired with all that the other had, it covers the whole.
  expect(standing(["a", "c"], [...known, merge(2, OTHER, ["b"], { b: "a" })]).status).toBe("mastered");
  const passed = [on(OTHER, 1, pass("b")), on(OTHER, 2, pass("d"))];
  const notKnown = standing(["a", "d"], [...passed, on(KEPT, 3, says("i_dont_know_this", "a")), merge(4, OTHER, ["b", "d"], { b: "a" })]);
  expect(notKnown.parts).toEqual([{ id: "a", state: "untouched" }, { id: "d", state: "passed" }]);
  expect(notKnown.status).toBe("learning");
});

test("a Part that was added or removed before a merge is there, or isn't, after it", () => {
  const steps: Step[] = [
    ...[1, 2, 3].map((day) => on(KEPT, day, pass("a"))),
    { concept: KEPT, day: 4, change: { does: "add", part: "new", text: "new", place: 1 } },
    { concept: OTHER, day: 4, change: { does: "remove", part: "gone", text: "gone", place: 1 } },
    on(OTHER, 5, pass("b")),
    merge(6, OTHER, ["b"], { b: "new" }),
  ];
  expect(standing(["a", "new"], steps)).toMatchObject({ status: "mastered", parts: [{ id: "a" }, { id: "new" }] });
});

test("a Concept that was merged can be merged again, with all it has", () => {
  const steps = [
    on(THIRD, 1, pass("t")), on(OTHER, 2, pass("b")), on(KEPT, 3, miss("a")),
    merge(4, THIRD, ["t"], { t: "b" }, OTHER),
    on(OTHER, 5, pass("b")),
    merge(6, OTHER, ["b"], { b: "a" }),
    on(KEPT, 7, pass("a")),
  ];
  expect(standing(["a"], steps)).toEqual(one(["a"], pass("a"), pass("a"), miss("a"), pass("a"), pass("a")));
});

describe("review dates", () => {
  const mastered = (concept: Id<"concepts">, part: string, day: number) => [0, 1, 2].map((n) => on(concept, day + n, pass(part)));

  test("follow their Parts, also if the result isn't mastered", () => {
    const steps = [...mastered(KEPT, "a", 0), on(KEPT, 20, pass("a")), merge(30, OTHER, ["b"], {})];
    expect(standing(["a", "b"], steps).status).toBe("learning");
    expect(dates(["a", "b"], steps)).toEqual([{ part: "a", on: 50 }]);
    const other = [...mastered(OTHER, "b", 0), on(OTHER, 20, pass("b")), merge(30, OTHER, ["b"], {})];
    expect(dates(["a", "b"], other)).toEqual([{ part: "b", on: 50 }]);
  });

  test("of a pair go by the answers to both", () => {
    const steps = [...mastered(KEPT, "a", 0), ...mastered(OTHER, "b", 5), merge(30, OTHER, ["b"], { b: "a" })];
    expect(dates(["a"], steps)).toEqual([{ part: "a", on: 14 }]);
    expect(dates(["a"], [...steps, on(KEPT, 31, pass("a"))])).toEqual([{ part: "a", on: 61 }]);
  });

  test("stay on one when the Learner said of the other that they don't know it", () => {
    const steps = [...mastered(KEPT, "a", 0), on(OTHER, 3, says("i_dont_know_this", "b")), merge(4, OTHER, ["b"], {})];
    expect(dates(["a", "b"], steps)).toEqual([{ part: "a", on: 9 }]);
  });
});
