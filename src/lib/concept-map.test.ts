import { expect, test } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { drawMap } from "./concept-map";

const concept = (name: string) => name as Id<"concepts">;
const chapter = (name: string) => name as Id<"chapters">;

/** Draws Concepts given by their Chapters, in the book's order. "C: A B" is C, which needs A and B. */
function draw(chapters: Record<string, string[]>, { columns = 4, selected }: { columns?: number; selected?: string } = {}) {
  const concepts = Object.entries(chapters).flatMap(([id, some]) =>
    some.map((one) => {
      const [name = "", needs = ""] = one.split(":");
      return { _id: concept(name), chapter: chapter(id), needs: needs.split(" ").filter(Boolean).map(concept) };
    }),
  );
  const { rows, places, lines } = drawMap(concepts, { columns, selected: selected === undefined ? undefined : concept(selected) });
  return {
    /** Each Chapter's rows, as they would be read. */
    rows: Object.fromEntries(
      Object.keys(chapters).map((id) => [
        id,
        Array.from({ length: rows.get(chapter(id)) ?? 0 }, (_, row) =>
          [...places]
            .filter(([, place]) => place.chapter === id && place.row === row)
            .toSorted(([, a], [, b]) => a.column - b.column)
            .map(([name]) => name)
            .join(" "),
        ),
      ]),
    ),
    lines: lines.map(({ from, to, ofSelected }) => `${from} ${to}${ofSelected ? " *" : ""}`).toSorted(),
  };
}

test("a Concept stands below all that it needs in its Chapter, and the rest stay in the book's order", () => {
  expect(draw({ Groups: ["A", "B: A", "C", "D: B C", "E: A"] }).rows).toEqual({ Groups: ["A C", "B E", "D"] });
});

test("a row that is full goes on in the next, above whatever needs those in it", () => {
  const chapters = { Groups: ["A", "B", "C", "D: A", "E"] };
  expect(draw(chapters, { columns: 4 }).rows).toEqual({ Groups: ["A B C E", "D"] });
  expect(draw(chapters, { columns: 3 }).rows).toEqual({ Groups: ["A B C", "E", "D"] });
});

test("what a Concept needs from another Chapter doesn't move it down", () => {
  expect(draw({ Groups: ["A", "B: A"], Rings: ["C: B", "D"] }).rows).toEqual({ Groups: ["A", "B"], Rings: ["C D"] });
});

test("lines within a Chapter always show, and those between Chapters only for the selected Concept", () => {
  const chapters = { Groups: ["A", "B: A"], Rings: ["C: A", "D: C B"], Fields: ["E: D"] };
  expect(draw(chapters).lines).toEqual(["A B", "C D"]);
  expect(draw(chapters, { selected: "D" }).lines).toEqual(["A B", "B D *", "C D *", "D E *"]);
  expect(draw(chapters, { selected: "A" }).lines).toEqual(["A B *", "A C *", "C D"]);
});

test("a line that others imply is left out, however long their way, also for the selected Concept", () => {
  const chapters = { Groups: ["A", "B: A", "C: B", "D: A C"] };
  expect(draw(chapters).lines).toEqual(["A B", "B C", "C D"]);
  expect(draw(chapters, { selected: "D" }).lines).toEqual(["A B", "B C", "C D *"]);
  expect(draw({ Groups: ["A", "B: A"], Rings: ["C: A B"] }, { selected: "C" }).lines).toEqual(["A B", "B C *"]);
});

test("a line within a Chapter stays if only lines that may be hidden imply it", () => {
  const chapters = { Groups: ["A", "B: A X"], Rings: ["X: A"] };
  expect(draw(chapters).lines).toEqual(["A B"]);
  expect(draw(chapters, { selected: "X" }).lines).toEqual(["A B", "A X *", "X B *"]);
});

test("a Concept without a Chapter, or not on the map, has no place and no lines", () => {
  const { places, lines } = drawMap(
    [{ _id: concept("A"), needs: [] }, { _id: concept("B"), chapter: chapter("Groups"), needs: [concept("A"), concept("Gone")] }],
    { columns: 4, selected: concept("B") },
  );
  expect([...places.keys()]).toEqual(["B"]);
  expect(lines).toEqual([]);
});

test("the Concepts for the Learner's goal have a place of their own", () => {
  const { places, rows, lines } = drawMap(
    [
      { _id: concept("A"), drafted: true, needs: [] },
      { _id: concept("B"), drafted: true, needs: [concept("A")] },
      { _id: concept("C"), chapter: chapter("Groups"), needs: [concept("B")] },
    ],
    { columns: 4 },
  );
  expect([...places].map(([name, { chapter, row }]) => `${name} ${chapter} ${row}`)).toEqual(["A goal 0", "B goal 1", "C Groups 0"]);
  expect([...rows]).toEqual([["goal", 2], ["Groups", 1]]);
  expect(lines).toHaveLength(1);
});
