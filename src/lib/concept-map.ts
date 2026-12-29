/** Works out what to draw of the Concept Map. Nothing here knows the page. */
import type { Id } from "../../convex/_generated/dataModel";

type ConceptId = Id<"concepts">;
type ChapterId = Id<"chapters">;
type Concept = { _id: ConceptId; chapter?: ChapterId; drafted?: true; needs: ConceptId[] };

/** In place of a Chapter, for the Concepts that were drafted for the Learner's goal. */
export const GOAL = "goal";
export type Group = ChapterId | typeof GOAL;

/** Where a Concept stands under its Chapter or the goal, counted from 0. */
export type Place = { chapter: Group; row: number; column: number };
/** A line from a Prerequisite to what it leads to. */
export type Line = { from: ConceptId; to: ConceptId; ofSelected: boolean };

/**
 * Places each Concept in its Chapter's rows, below all that it needs there, and says which lines to
 * draw: those within a Chapter, and those of the selected Concept to other Chapters.
 */
export function drawMap(concepts: Concept[], { columns, selected }: { columns: number; selected?: ConceptId }) {
  const places = new Map<ConceptId, Place>();
  const rows = new Map<Group, number>();
  for (const [chapter, some] of Map.groupBy(concepts, ({ drafted, chapter }) => (drafted ? GOAL : chapter))) {
    if (!chapter) continue;
    const levelOf = levelsIn(some);
    let row = 0;
    for (const [, level] of [...Map.groupBy(some, levelOf)].toSorted(([a], [b]) => a - b)) {
      for (const [i, { _id }] of level.entries()) {
        places.set(_id, { chapter, row: row + Math.floor(i / columns), column: i % columns });
      }
      row += Math.ceil(level.length / columns);
    }
    rows.set(chapter, row);
  }
  return { places, rows, lines: linesBetween(concepts, places, selected) };
}

function linesBetween(concepts: Concept[], places: Map<ConceptId, Place>, selected?: ConceptId): Line[] {
  const isWithin = (from: ConceptId, to: ConceptId) => places.get(from)?.chapter === places.get(to)?.chapter;
  const isImplied = impliedBy(concepts, () => true);
  // Only by lines that always show too, or the map would say nothing of it.
  const isImpliedWithin = impliedBy(concepts, isWithin);
  return concepts.flatMap(({ _id: to, needs }) =>
    needs.flatMap((from) => {
      const ofSelected = from === selected || to === selected;
      if (!places.has(from) || !places.has(to)) return [];
      const isDrawn = isWithin(from, to) ? !isImpliedWithin(from, to) : ofSelected && !isImplied(from, to);
      return isDrawn ? [{ from, to, ofSelected }] : [];
    }),
  );
}

/** Tells whether some of the links lead from one Concept to another by way of a third. */
function impliedBy(concepts: Concept[], counts: (from: ConceptId, to: ConceptId) => boolean) {
  const needs = new Map(concepts.map(({ _id, needs }) => [_id, needs.filter((one) => counts(one, _id))]));
  const known = new Map<ConceptId, Set<ConceptId>>();
  /** All that a Concept needs, also by way of others. */
  const allNeededBy = (id: ConceptId): Set<ConceptId> => {
    let all = known.get(id);
    if (!all) {
      all = new Set();
      known.set(id, all);
      for (const one of needs.get(id) ?? []) for (const each of [one, ...allNeededBy(one)]) all.add(each);
    }
    return all;
  };
  return (from: ConceptId, to: ConceptId) => (needs.get(to) ?? []).some((one) => one !== from && allNeededBy(one).has(from));
}

/** Says how many of a Chapter's Concepts stand above one at the least: the longest way to it through what it needs there. */
function levelsIn(concepts: Concept[]) {
  const byId = new Map(concepts.map((concept) => [concept._id, concept]));
  const levels = new Map<ConceptId, number>();
  const levelOf = ({ _id, needs }: Concept): number => {
    const known = levels.get(_id);
    if (known !== undefined) return known;
    // Ends a loop, though the map has none.
    levels.set(_id, 0);
    const above = needs.flatMap((id) => byId.get(id) ?? []).map(levelOf);
    const level = Math.max(-1, ...above) + 1;
    levels.set(_id, level);
    return level;
  };
  return levelOf;
}
