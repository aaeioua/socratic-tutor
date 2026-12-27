/**
 * The Learner Model's rules: where a Concept stands after its results and the
 * Learner's corrections and edits. Results go by Bayesian Knowledge Tracing and a
 * pass on every Part, as ADR 0001 says. Nothing here knows the database.
 */
import type { Change } from "./edits";
import type { PartId, PartState, Result } from "./policy";

/** The chance that a Concept is known before any answer. */
export const PRIOR = 0.2;
// That it is learned from one answer to the next.
export const LEARN = 0.1;
// Of a pass without knowing it, and of a miss in spite of knowing it.
export const GUESS = 0.2;
export const SLIP = 0.1;
/** The least estimate at which a Concept can be mastered. */
export const MASTERED_FROM = 0.95;

/** What counts of a result. */
export type Logged = Pick<Result, "part" | "kind" | "outcome">;

/** The Learner's own word on a Concept, with the Parts it had then. */
export type Correction = { says: "i_know_this" | "i_dont_know_this"; parts: PartId[] };

export type Standing = {
  status: "not_started" | "learning" | "mastered";
  // The probability that the Concept is known.
  estimate: number;
  // In the Concept's order.
  parts: { id: PartId; state: PartState }[];
  // The Parts that have a result or the Learner's word, the one asked about longest ago first.
  asked: PartId[];
  // Those that the Learner said they know, without an answer that counted since.
  onWord: PartId[];
};

/** Where a Concept that began with these Parts stands after its log, oldest entry first. */
export function standingFrom(parts: PartId[], log: (Logged | Correction | Change)[]): Standing {
  return log.reduce(withEntry, startOf(parts));
}

/** Where it stands before anything is known of it. */
export function startOf(parts: PartId[]): Standing {
  return {
    status: "not_started",
    estimate: PRIOR,
    parts: parts.map((id) => ({ id, state: "untouched" })),
    asked: [],
    onWord: [],
  };
}

/** Where it stands after one more entry in its log. */
export function withEntry(before: Standing, entry: Logged | Correction | Change): Standing {
  if ("does" in entry) return withChange(before, entry);
  if (!("says" in entry)) return withResult(before, entry);
  return entry.says === "i_know_this" ? withWord(before, entry.parts) : startOf(before.parts.map(({ id }) => id));
}

/** Where it stands after an edit. New words change nothing, and neither moves the estimate. */
function withChange(before: Standing, change: Change): Standing {
  if (change.does === "add") {
    return {
      ...before,
      status: before.status === "mastered" ? "learning" : before.status,
      parts: before.parts.toSpliced(change.place, 0, { id: change.part, state: "untouched" }),
    };
  }
  if (change.does !== "remove") return before;
  const isLeft = (id: PartId) => id !== change.part;
  const parts = before.parts.filter(({ id }) => isLeft(id));
  return {
    ...before,
    // It may have been all that was left to pass.
    status: before.status === "learning" && meetsBar(before.estimate, parts) ? "mastered" : before.status,
    parts,
    asked: before.asked.filter(isLeft),
    onWord: before.onWord.filter(isLeft),
  };
}

function meetsBar(estimate: number, parts: Standing["parts"]) {
  return estimate >= MASTERED_FROM && parts.every(({ state }) => state === "passed");
}

/** Where it stands once the Learner has said that they know these Parts, whatever came before. */
function withWord(before: Standing, known: PartId[]): Standing {
  const onWord = before.parts.map(({ id }) => id).filter((id) => known.includes(id));
  const parts = before.parts.map((part) => (known.includes(part.id) ? { ...part, state: "passed" as const } : part));
  return {
    // A Part that the Concept got later isn't covered.
    status: parts.every(({ state }) => state === "passed") ? "mastered" : "learning",
    estimate: MASTERED_FROM,
    parts,
    asked: [...onWord.filter((id) => !before.asked.includes(id)), ...before.asked],
    onWord,
  };
}

/** Where it stands after one more result. */
export function withResult(before: Standing, { part: id, kind, outcome }: Logged): Standing {
  const parts = before.parts.map((part) => (part.id === id ? { id, state: stateAfter(part.state, kind, outcome) } : part));
  const estimate = outcome === "not_counted" ? before.estimate : estimateAfter(before.estimate, outcome === "pass");
  // Once mastered, only a miss takes it away.
  const isMastered = outcome !== "miss" && (before.status === "mastered" || meetsBar(estimate, parts));
  return {
    status: isMastered ? "mastered" : "learning",
    estimate,
    parts,
    // The Concept may not have the Part any more.
    asked: parts.some((part) => part.id === id) ? [...before.asked.filter((one) => one !== id), id] : before.asked,
    onWord: outcome === "not_counted" ? before.onWord : before.onWord.filter((one) => one !== id),
  };
}

function stateAfter(before: PartState, kind: Result["kind"], outcome: Result["outcome"]): PartState {
  if (outcome === "pass") return "passed";
  if (outcome === "miss") return "shaky";
  if (before === "passed") return before;
  return kind === "wants_answer" ? "shown" : "shaky";
}

/** Bayes' rule, and then the chance that it was learned from this answer. */
function estimateAfter(before: number, passed: boolean) {
  const known = before * (passed ? 1 - SLIP : SLIP);
  const unknown = (1 - before) * (passed ? GUESS : 1 - GUESS);
  const now = known / (known + unknown);
  return now + (1 - now) * LEARN;
}
