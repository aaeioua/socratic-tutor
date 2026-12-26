import { expect, test } from "vitest";
import { dayIn, reviewDatesFrom, reviewsFrom, startOfDay, toReview, verdictOn } from "./reviewDates";
import type { Dated } from "./reviewDates";

const pass = (part: string, at: string): Dated => ({ part, kind: "right", outcome: "pass", at: Date.parse(at) });

const miss = (part: string, at: string): Dated => ({ part, kind: "wrong", outcome: "miss", at: Date.parse(at) });
const uncounted = (part: string, at: string): Dated => ({ part, kind: "partial", outcome: "not_counted", at: Date.parse(at) });
const says = (says: "i_know_this" | "i_dont_know_this", at: string): Dated => ({ says, parts: ["a", "b"], at: Date.parse(at) });

/** The dates of a Concept with Parts a and b, as the calendar says them. */
function dates(log: Dated[], timeZone = "UTC") {
  const all = reviewDatesFrom(["a", "b"], log, timeZone);
  return Object.fromEntries(
    all.map(({ part, on }) => [part, on === undefined ? "missed" : new Date(startOfDay(on)).toISOString().slice(0, 10)]),
  );
}

// Three passes are the fewest that master it.
const MASTERED = [pass("a", "2027-01-01T12:00Z"), pass("b", "2027-01-03T12:00Z"), pass("a", "2027-01-04T12:00Z")];

test("dates begin when the Concept is first mastered, 7 days after the last pass on each Part", () => {
  expect(dates(MASTERED.slice(0, 2))).toEqual({});
  expect(dates(MASTERED)).toEqual({ a: "2027-01-11", b: "2027-01-10" });
});

test("a day is the one on the Learner's calendar", () => {
  const at = Date.parse("2027-01-01T23:30Z");
  expect(dayIn("UTC")(at)).toBe(20_819);
  expect(dayIn("Europe/Berlin")(at)).toBe(20_820);
  expect(dayIn("America/New_York")(at)).toBe(20_819);
});

test("a pass when Due moves the Part to the next gap, up to 180 days", () => {
  const log = [...MASTERED, pass("a", "2027-01-11T12:00Z")];
  expect(dates(log)).toEqual({ a: "2027-02-10", b: "2027-01-10" });
  log.push(pass("a", "2027-02-10T12:00Z"));
  expect(dates(log).a).toBe("2027-05-11");
  log.push(pass("a", "2027-05-11T12:00Z"));
  expect(dates(log).a).toBe("2027-11-07");
  log.push(pass("a", "2027-11-07T12:00Z"));
  expect(dates(log).a).toBe("2028-05-05");
});

test("a pass moves the Part to the next gap however late it is, and no further", () => {
  expect(dates([...MASTERED, pass("a", "2027-12-01T12:00Z")]).a).toBe("2027-12-31");
});

test("an early pass begins the same gap again from that day", () => {
  expect(dates([...MASTERED, pass("a", "2027-01-10T12:00Z")]).a).toBe("2027-01-17");
  expect(dates([...MASTERED, pass("a", "2027-01-11T12:00Z"), pass("a", "2027-01-20T12:00Z")]).a).toBe("2027-02-19");
});

test("a pass before the Concept was mastered moves no Part to another gap", () => {
  const log = [pass("a", "2027-01-01T12:00Z"), pass("a", "2027-02-01T12:00Z"), pass("b", "2027-03-01T12:00Z")];
  expect(dates(log)).toEqual({ a: "2027-02-08", b: "2027-03-08" });
});

test("a miss leaves the Part without a date until it is passed, which begins 7 days again", () => {
  const log = [...MASTERED, pass("a", "2027-01-11T12:00Z"), miss("a", "2027-02-10T12:00Z")];
  expect(dates(log)).toEqual({ a: "missed", b: "2027-01-10" });
  log.push(uncounted("a", "2027-02-11T12:00Z"));
  expect(dates(log).a).toBe("missed");
  log.push(pass("a", "2027-02-20T12:00Z"));
  expect(dates(log)).toEqual({ a: "2027-02-27", b: "2027-01-10" });
  log.push(pass("a", "2027-02-27T12:00Z"));
  expect(dates(log).a).toBe("2027-03-29");
});

test("the other Part goes on by its own dates while the Concept is learning", () => {
  const log = [...MASTERED, miss("a", "2027-01-09T12:00Z"), pass("b", "2027-01-10T12:00Z")];
  expect(dates(log)).toEqual({ a: "missed", b: "2027-02-09" });
});

test("a result that isn't counted changes no date", () => {
  expect(dates([...MASTERED, uncounted("a", "2027-01-11T12:00Z")])).toEqual(dates(MASTERED));
});

test("I know this sets every Part to 90 days from that day, unless its date is later", () => {
  expect(dates([says("i_know_this", "2027-01-01T12:00Z")])).toEqual({ a: "2027-04-01", b: "2027-04-01" });

  const late = [
    ...MASTERED,
    pass("a", "2027-01-11T12:00Z"),
    pass("a", "2027-02-10T12:00Z"),
    pass("a", "2027-05-11T12:00Z"),
    miss("b", "2027-05-12T12:00Z"),
    says("i_know_this", "2027-05-20T12:00Z"),
  ];
  expect(dates(late)).toEqual({ a: "2027-11-07", b: "2027-08-18" });
  // What each goes on to shows which gap it had.
  late.push(pass("a", "2027-11-07T12:00Z"), pass("b", "2027-11-07T12:00Z"));
  expect(dates(late)).toEqual({ a: "2028-05-05", b: "2028-05-05" });
});

test("I don't know this clears the dates until the Concept is mastered again", () => {
  const log = [...MASTERED, pass("a", "2027-01-11T12:00Z"), says("i_dont_know_this", "2027-01-12T12:00Z")];
  expect(dates(log)).toEqual({});
  log.push(pass("a", "2027-02-15T12:00Z"), pass("b", "2027-02-15T12:00Z"));
  expect(dates(log)).toEqual({});
  log.push(pass("a", "2027-02-16T12:00Z"));
  expect(dates(log)).toEqual({ a: "2027-02-23", b: "2027-02-22" });
});

test("in another time zone, the same answers can fall on other days", () => {
  const log = [
    pass("a", "2027-01-01T02:00Z"),
    pass("b", "2027-01-02T02:00Z"),
    pass("a", "2027-01-04T02:00Z"),
    pass("a", "2027-01-10T12:00Z"),
  ];
  // The last pass is a day early in London. In Auckland it is the 11th already, when the Part is Due.
  expect(dates(log, "Europe/London").a).toBe("2027-01-17");
  expect(dates(log, "Pacific/Auckland").a).toBe("2027-02-10");
});

test("a day counts as one when summer time begins or ends in between", () => {
  // Berlin's clocks go forward on 28 March 2027 and back on 31 October.
  const spring = [says("i_know_this", "2026-12-01T12:00Z"), miss("a", "2027-03-20T12:00Z"), pass("a", "2027-03-22T22:30Z")];
  expect(dates(spring, "Europe/Berlin").a).toBe("2027-03-29");
  // Half past midnight on the 29th, although less than 7 times 24 hours have gone by since.
  expect(dates([...spring, pass("a", "2027-03-28T22:30Z")], "Europe/Berlin").a).toBe("2027-04-28");
  const autumn = [says("i_know_this", "2027-07-01T12:00Z"), miss("a", "2027-10-20T12:00Z"), pass("a", "2027-10-25T22:30Z")];
  expect(dates(autumn, "Europe/Berlin").a).toBe("2027-11-02");
  // A quarter to midnight on the 1st, although 7 times 24 hours have gone by.
  expect(dates([...autumn, pass("a", "2027-11-01T22:45Z")], "Europe/Berlin").a).toBe("2027-11-08");
});

test("the same log always gives the same dates", () => {
  const log = [...MASTERED, miss("b", "2027-01-10T12:00Z"), says("i_know_this", "2027-01-11T12:00Z"), pass("b", "2027-01-12T12:00Z")];
  const before = structuredClone(log);
  expect(dates(log)).toEqual(dates(log));
  expect(log).toEqual(before);
});

test("a Review takes missed Parts first, then the longest Due, and none that isn't Due yet", () => {
  const dates = [{ part: "due", on: 10 }, { part: "later", on: 11 }, { part: "longer", on: 3 }, { part: "missed" }];
  expect(toReview(dates, 10).map(({ part }) => part)).toEqual(["missed", "longer", "due"]);
  expect(toReview(undefined, 10)).toEqual([]);
});

/** The gap and the outcome of each answer that was a Review, for a Concept with Parts a and b. */
const reviews = (log: Dated[], timeZone = "UTC") =>
  reviewsFrom(["a", "b"], log, timeZone).map(({ gap, isPassed }) => [gap, isPassed ? "pass" : "miss"]);

test("the first pass or miss on each Part once it is Due is its first Review", () => {
  expect(reviews(MASTERED)).toEqual([]);
  const log = [...MASTERED, pass("a", "2027-01-11T12:00Z"), miss("b", "2027-01-20T12:00Z")];
  expect(reviews(log)).toEqual([[7, "pass"], [7, "miss"]]);
});

test("an early pass is no Review, and the answer after the gap it began again is the first", () => {
  const log = [...MASTERED, pass("a", "2027-01-10T12:00Z"), pass("a", "2027-01-16T12:00Z")];
  expect(reviews(log)).toEqual([]);
  expect(reviews([...log, miss("a", "2027-01-23T12:00Z")])).toEqual([[7, "miss"]]);
});

test("a result that isn't counted is no Review, and the next pass or miss decides", () => {
  const log = [...MASTERED, uncounted("a", "2027-01-11T12:00Z")];
  expect(reviews(log)).toEqual([]);
  expect(reviews([...log, pass("a", "2027-01-11T12:05Z")])).toEqual([[7, "pass"]]);
});

test("the 7 days after a miss are left out, also after an early pass, and the gaps after them count", () => {
  const log = [...MASTERED, miss("a", "2027-01-11T12:00Z"), pass("a", "2027-01-11T12:05Z")];
  log.push(pass("a", "2027-01-12T12:00Z"), pass("a", "2027-01-19T12:00Z"));
  expect(reviews(log)).toEqual([[7, "miss"]]);
  log.push(pass("a", "2027-02-18T12:00Z"));
  expect(reviews(log)).toEqual([[7, "miss"], [30, "pass"]]);
});

test("a Part missed early has no first Review", () => {
  const log = [...MASTERED, miss("a", "2027-01-09T12:00Z"), pass("a", "2027-01-09T12:05Z"), pass("a", "2027-01-16T12:00Z")];
  expect(reviews(log)).toEqual([]);
});

test("a miss before the Concept was mastered leaves the first gap as it is", () => {
  const log = [miss("a", "2027-01-01T09:00Z"), ...MASTERED, pass("a", "2027-01-05T12:00Z"), pass("a", "2027-01-12T12:00Z")];
  expect(reviews(log)).toEqual([[7, "pass"]]);
});

test("each later gap counts by its length, and 180 days every time", () => {
  const log = [...MASTERED];
  for (const day of ["2027-01-11", "2027-02-10", "2027-05-11", "2027-11-07"]) log.push(pass("a", `${day}T12:00Z`));
  log.push(miss("a", "2028-05-05T12:00Z"));
  expect(reviews(log)).toEqual([[7, "pass"], [30, "pass"], [90, "pass"], [180, "pass"], [180, "miss"]]);
});

test("after I know this, the first Review is one of the 90-day gap", () => {
  const log = [says("i_know_this", "2027-01-01T12:00Z"), pass("a", "2027-03-31T12:00Z"), miss("b", "2027-04-01T12:00Z")];
  expect(reviews(log)).toEqual([[90, "miss"]]);
});

test("I don't know this keeps the Reviews before it, and the Parts have a first one again once mastered again", () => {
  const log = [...MASTERED, miss("a", "2027-01-11T12:00Z"), says("i_dont_know_this", "2027-01-12T12:00Z")];
  log.push(pass("a", "2027-02-15T12:00Z"), pass("b", "2027-02-15T12:00Z"), pass("a", "2027-02-16T12:00Z"));
  expect(reviews(log)).toEqual([[7, "miss"]]);
  expect(reviews([...log, pass("a", "2027-02-23T12:00Z")])).toEqual([[7, "miss"], [7, "pass"]]);
});

test("whether an answer was early goes by the Learner's calendar", () => {
  const log = [...MASTERED, pass("a", "2027-01-05T02:00Z"), pass("a", "2027-01-11T12:00Z")];
  expect(reviews(log, "Europe/London")).toEqual([]);
  expect(reviews(log, "Pacific/Auckland")).toEqual([[7, "pass"]]);
});

test("first Reviews say something from 30 on, and under 80% is too few", () => {
  expect(verdictOn({ count: 0, of: 0 })).toBe("too_early");
  expect(verdictOn({ count: 0, of: 29 })).toBe("too_early");
  expect(verdictOn({ count: 23, of: 30 })).toBe("too_few");
  expect(verdictOn({ count: 24, of: 30 })).toBe("enough");
  expect(verdictOn({ count: 79, of: 100 })).toBe("too_few");
});
