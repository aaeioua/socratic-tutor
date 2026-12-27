import { expect, test } from "vitest";
import { changed, lastEdit, takingBack, withoutUndone, wordsOfRemoved } from "./edits";
import type { Change, Editable } from "./edits";
import type { Id } from "./_generated/dataModel";
import { standingFrom } from "./mastery";
import type { Correction, Logged } from "./mastery";
import { reviewDatesFrom, startOfDay } from "./reviewDates";
import type { Dated } from "./reviewDates";

const COSETS: Editable = { name: "Cosets", can: "Can count them.", parts: [{ id: "a", text: "left" }, { id: "b", text: "right" }, { id: "c", text: "size" }] };

const pass = (part: string): Logged => ({ part, kind: "right", outcome: "pass" });
const miss = (part: string): Logged => ({ part, kind: "wrong", outcome: "miss" });
const KNOWN: Correction = { says: "i_know_this", parts: ["a", "b"] };
const add = (part: string, place = 2): Change => ({ does: "add", part, text: part, place });
const remove = (part: string, place = 1): Change => ({ does: "remove", part, text: part, place });
/** Where a Concept stands that began with Parts a and b. */
const after = (...log: Parameters<typeof standingFrom>[1]) => standingFrom(["a", "b"], log);
const MASTERED = [pass("a"), pass("b"), pass("a")];

test.each<[string, Change, Editable]>([
  ["a new name", { does: "rename", from: "Cosets", to: "Shifts" }, { ...COSETS, name: "Shifts" }],
  [
    "other words for a Part",
    { does: "reword", part: "b", from: "right", to: "on the right" },
    { ...COSETS, parts: [{ id: "a", text: "left" }, { id: "b", text: "on the right" }, { id: "c", text: "size" }] },
  ],
  [
    "a Part more",
    { does: "add", part: "d", text: "index", place: 3 },
    { ...COSETS, parts: [...COSETS.parts, { id: "d", text: "index" }] },
  ],
  [
    "a Part less",
    { does: "remove", part: "b", text: "right", place: 1 },
    { ...COSETS, parts: [{ id: "a", text: "left" }, { id: "c", text: "size" }] },
  ],
  [
    "a split",
    { does: "split", other: "new" as Id<"concepts">, name: "Sizes", moved: ["b", "c"], parts: COSETS.parts, can: COSETS.can, dropped: [] },
    { name: "Cosets", can: "Can show an understanding of this: left.", parts: [{ id: "a", text: "left" }] },
  ],
])("%s changes only that, and taking it back gives what there was", (_, change, expected) => {
  expect(changed(COSETS, change)).toEqual(expected);
  expect(changed(expected, takingBack(change))).toEqual(COSETS);
});

test("edits are undone one at a time, the latest first, also with new ones between", () => {
  const edit = (id: string) => ({ _id: id, type: "edit" as const });
  const undo = (of: string) => ({ _id: `undo ${of}`, type: "undo" as const, edit: of });
  const log = [edit("1"), edit("2"), undo("2"), edit("3")];
  expect(lastEdit(log)?._id).toBe("3");
  log.push(undo("3"));
  expect(lastEdit(log)?._id).toBe("1");
  log.push(undo("1"));
  expect(lastEdit(log)).toBeUndefined();
  expect(withoutUndone([...log, edit("4")]).map(({ _id }) => _id)).toEqual(["4"]);
});

test("a removed Part keeps the words it had last, and one that is back isn't removed", () => {
  const changes = [remove("b"), takingBack(remove("b")), { ...remove("b"), text: "newer" } as Change, add("d")];
  expect(wordsOfRemoved(changes)).toEqual(new Map([["b", "newer"]]));
});

test("a mastered Concept is learning after a Part is added, until that is passed", () => {
  expect(after(...MASTERED, add("c"))).toMatchObject({ status: "learning", parts: [{ state: "passed" }, { state: "passed" }, { id: "c", state: "untouched" }] });
  expect(after(...MASTERED, add("c")).estimate).toBe(after(...MASTERED).estimate);
  expect(after(...MASTERED, add("c"), pass("a")).status).toBe("learning");
  expect(after(...MASTERED, add("c"), pass("c")).status).toBe("mastered");
  expect(after(add("c")).status).toBe("not_started");
});

test("an earlier \"I know this\" doesn't cover a Part that was added since", () => {
  expect(after(KNOWN, add("c"))).toMatchObject({ status: "learning", onWord: ["a", "b"] });
  expect(after(KNOWN, add("c"), pass("c")).status).toBe("mastered");
});

test("removing the Part that was left to pass completes the Concept, but only at 0.95", () => {
  const onA = [pass("a"), pass("a"), pass("a")];
  expect(after(...onA).status).toBe("learning");
  expect(after(...onA, remove("b"))).toMatchObject({ status: "mastered", parts: [{ id: "a", state: "passed" }] });
  expect(after(pass("a"), remove("b")).status).toBe("learning");
  expect(after(...onA, miss("b"), remove("b")).status).toBe("learning");
  expect(after(remove("b")).status).toBe("not_started");
});

test("a removed Part is no longer the one asked about longest ago, nor on the Learner's word", () => {
  expect(after(pass("b"), pass("a"), remove("b")).asked).toEqual(["a"]);
  expect(after(KNOWN, remove("b")).onWord).toEqual(["a"]);
  // Nor is one that only a result knows of any more.
  expect(after(pass("gone")).asked).toEqual([]);
});

test("a new Part leaves the review dates of the others, and gets its own when it is passed", () => {
  const on = (day: string, entry: Logged | Correction | Change): Dated => ({ ...entry, at: Date.parse(`2027-01-${day}T12:00Z`) });
  const log = [on("01", pass("a")), on("03", pass("b")), on("04", pass("a"))];
  const dates = (...more: Dated[]) =>
    reviewDatesFrom(["a", "b"], [...log, ...more], "UTC").map(({ part, on }) => [part, new Date(startOfDay(on!)).toISOString().slice(0, 10)]);
  expect(dates()).toEqual([["a", "2027-01-11"], ["b", "2027-01-10"]]);
  expect(dates(on("05", add("c")))).toEqual(dates());
  expect(dates(on("05", add("c")), on("06", pass("c")))).toEqual([...dates(), ["c", "2027-01-13"]]);
  expect(dates(on("05", remove("b")))).toEqual([["a", "2027-01-11"]]);
  // Completed by the removal, so its dates begin with it.
  const early = [on("01", pass("a")), on("02", pass("a")), on("03", pass("a"))];
  expect(reviewDatesFrom(["a", "b"], early, "UTC")).toEqual([]);
  expect(reviewDatesFrom(["a", "b"], [...early, on("04", remove("b"))], "UTC")).toMatchObject([{ part: "a" }]);
});
