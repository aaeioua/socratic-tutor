/**
 * The Learner Model's rules: where a Concept stands after its results and the
 * Learner's corrections and edits. Results go by Bayesian Knowledge Tracing and a
 * pass on every Part, as ADR 0001 says. Nothing here knows the database.
 */
import type { Infer } from "convex/values";
import type { Change, Counting, Pairs } from "./edits";
import type { PartId, PartState, Result } from "./policy";
import type { values } from "./schema";

export type Values = Infer<typeof values>;
/** The app's starting values. They hold until others are fitted to the Learner's answers, or the Learner sets their own. */
export const STARTING: Values = { prior: 0.2, learn: 0.1, guess: 0.2, slip: 0.1 };
/** The estimate of a Concept before any answer has counted, also once another prior was fitted or set. */
export const PRIOR = STARTING.prior;
/** The least estimate at which a Concept can be mastered. */
export const MASTERED_FROM = 0.95;

/** What counts of a result. */
export type Logged = Pick<Result, "part" | "kind" | "outcome"> & {
  // Those that were in force when the answer was given, unless they were the app's starting ones.
  values?: Values;
  // Which model judged it, and when it came into the log. Only outcomes.ts needs these.
  model?: string;
  loggedAt?: number;
};

/** The Learner's own word on a Concept, with the Parts it had then. */
export type Correction = { says: "i_know_this" | "i_dont_know_this"; parts: PartId[] };

/** Another Concept is merged into this one, with all that counted for it until then. */
export type Joining = {
  joins: Counting;
  pairs: Pairs;
  // The Parts that this one gets from it.
  moved: PartId[];
  // What was answered on both and said of them until then, in the order of time.
  said: (Logged | Correction)[];
};

/** Some Parts went to another Concept, and this is the half that kept its name or the one they moved to. */
export type Parting = { splits: PartId[]; half: "kept" | "moved" };

export type Standing = {
  status: "not_started" | "learning" | "mastered";
  // The probability that the Concept is known.
  estimate: number;
  // It goes by an answer or the Learner's word. Until then, the first answer brings the prior with it.
  begun?: true;
  // In the Concept's order.
  parts: { id: PartId; state: PartState }[];
  // The Parts that have a result or the Learner's word, the one asked about longest ago first.
  asked: PartId[];
  // Those that the Learner said they know, without an answer that counted since.
  onWord: PartId[];
};

/** Where a Concept that began with these Parts stands after its log, oldest entry first. */
export function standingFrom(parts: PartId[], log: (Logged | Correction | Change | Joining | Parting)[]): Standing {
  return log.reduce<Standing>((before, entry) => ("joins" in entry ? withJoined(before, entry) : withEntry(before, entry)), startOf(parts));
}

/**
 * Where it stands once another Concept is merged into it: as if every answer to either had been given
 * to this one. If both were mastered it is too, although the Learner's word on one can have made the
 * answers to the other count for less.
 */
export function withJoined(before: Standing, { joins, moved, said }: Joining): Standing {
  const other = standingFrom(joins.parts, joins.log);
  const merged = said.reduce(withEntry, startOf([...before.parts.map(({ id }) => id), ...moved]));
  if (before.status !== "mastered" || other.status !== "mastered") {
    // Its estimate can come from answers on Parts that went to another Concept.
    return isUntouched(merged.parts) ? { ...merged, status: "not_started" } : merged;
  }
  return { ...merged, status: "mastered", estimate: Math.max(merged.estimate, MASTERED_FROM) };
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
export function withEntry(before: Standing, entry: Logged | Correction | Change | Parting): Standing {
  if ("splits" in entry) return withHalf(before, entry);
  if ("does" in entry) return withChange(before, entry);
  if (!("says" in entry)) return withResult(before, entry);
  return entry.says === "i_know_this" ? withWord(before, entry.parts) : withoutWord(before, entry.parts);
}

/** Where it stands once the Learner has said that they don't know these Parts. Others may be there by a merge. */
function withoutWord(before: Standing, unknown: PartId[]): Standing {
  const isLeft = (id: PartId) => !unknown.includes(id);
  const parts = before.parts.map((part) => (isLeft(part.id) ? part : { id: part.id, state: "untouched" as const }));
  return {
    status: isUntouched(parts) ? "not_started" : "learning",
    estimate: PRIOR,
    parts,
    asked: before.asked.filter(isLeft),
    onWord: before.onWord.filter(isLeft),
  };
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

/** Whether a Part is in this half. */
export function isInHalf({ splits, half }: Parting, part: PartId) {
  return splits.includes(part) === (half === "moved");
}

/**
 * Where one half stands after a split. It keeps the estimate, which its own answers alone may not give. One with
 * no Part that was asked about isn't started.
 */
function withHalf(before: Standing, parting: Parting): Standing {
  const isLeft = (id: PartId) => isInHalf(parting, id);
  const parts = before.parts.filter(({ id }) => isLeft(id));
  const isMastered = before.status === "mastered" || meetsBar(before.estimate, parts);
  return {
    ...before,
    status: isMastered ? "mastered" : isUntouched(parts) ? "not_started" : "learning",
    parts,
    asked: before.asked.filter(isLeft),
    onWord: before.onWord.filter(isLeft),
  };
}

function isUntouched(parts: Standing["parts"]) {
  return parts.every(({ state }) => state === "untouched");
}

function meetsBar(estimate: number, parts: Standing["parts"]) {
  return estimate >= MASTERED_FROM && parts.every(({ state }) => state === "passed");
}

/** Where it stands once the Learner has said that they know these Parts, whatever came before. */
function withWord(before: Standing, known: PartId[]): Standing {
  // They may have said it before of others, which came by a merge.
  const onWord = before.parts.map(({ id }) => id).filter((id) => known.includes(id) || before.onWord.includes(id));
  const parts = before.parts.map((part) => (known.includes(part.id) ? { ...part, state: "passed" as const } : part));
  return {
    // A Part that the Concept got later isn't covered.
    status: parts.every(({ state }) => state === "passed") ? "mastered" : "learning",
    estimate: MASTERED_FROM,
    begun: true,
    parts,
    asked: [...onWord.filter((id) => !before.asked.includes(id)), ...before.asked],
    onWord,
  };
}

/** Where it stands after one more result. */
export function withResult(before: Standing, { part: id, kind, outcome, values = STARTING }: Logged): Standing {
  const parts = before.parts.map((part) => (part.id === id ? { id, state: stateAfter(part.state, kind, outcome) } : part));
  const counts = outcome !== "not_counted";
  const estimate = counts ? estimateAfter(before.begun ? before.estimate : values.prior, outcome === "pass", values) : before.estimate;
  // Once mastered, only a miss takes it away.
  const isMastered = outcome !== "miss" && (before.status === "mastered" || meetsBar(estimate, parts));
  return {
    status: isMastered ? "mastered" : "learning",
    estimate,
    begun: counts || before.begun,
    parts,
    // The Concept may not have the Part any more.
    asked: parts.some((part) => part.id === id) ? [...before.asked.filter((one) => one !== id), id] : before.asked,
    onWord: counts ? before.onWord.filter((one) => one !== id) : before.onWord,
  };
}

function stateAfter(before: PartState, kind: Result["kind"], outcome: Result["outcome"]): PartState {
  if (outcome === "pass") return "passed";
  if (outcome === "miss") return "shaky";
  if (before === "passed") return before;
  return kind === "wants_answer" ? "shown" : "shaky";
}

/** Bayes' rule, and then the chance that it was learned from this answer. */
function estimateAfter(before: number, passed: boolean, { learn, guess, slip }: Values) {
  const known = before * (passed ? 1 - slip : slip);
  const unknown = (1 - before) * (passed ? guess : 1 - guess);
  const now = known / (known + unknown);
  return now + (1 - now) * learn;
}
