/**
 * The rules for when each Part of a mastered Concept is Due for Review, and for which
 * answers came when it was. They work it out from the log, in the Learner's time zone.
 * Nothing here knows the database or the time.
 */
import { sure } from "./checks";
import { inParts, onlyOn, partAfter } from "./edits";
import type { Change } from "./edits";
import { isInHalf, startOf, withEntry, withJoined } from "./mastery";
import type { Correction, Joining, Logged, Parting } from "./mastery";
import type { PartId } from "./policy";

/** A day on a calendar, as the number of days from 1 January 1970 to it. */
export type Day = number;

/** An entry of the log that counts, with its time. */
export type Dated = (Logged | Correction | Change | Joining | Parting) & { at: number };

/** The day from which a Part is Due. Without one, it was missed and hasn't been passed since, so it can be reviewed at any time. */
export type ReviewDate = { part: PartId; on?: Day };

// In days. After the last, the gap stays the same.
export const FIRST_GAP = 7;
export const LATER_GAPS = [30, 90, 180] as const;
type Gap = typeof FIRST_GAP | (typeof LATER_GAPS)[number];
// After "I know this".
const GAP_ON_WORD = 90;
const DAY = 24 * 60 * 60 * 1000;

/** Tells which day a time falls on in a time zone. */
export function dayIn(timeZone: string): (at: number) => Day {
  const calendar = new Intl.DateTimeFormat("en", { timeZone, calendar: "gregory", year: "numeric", month: "numeric", day: "numeric" });
  return (at) => {
    const fields = new Map(calendar.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(sure(fields.get("year")), sure(fields.get("month")) - 1, sure(fields.get("day"))) / DAY;
  };
}

/** When a day starts in UTC, to write its date there. */
export function startOfDay(day: Day) {
  return day * DAY;
}

/** The gap that a Part is in, or begins with its next pass, and the day from which it is Due. */
type Planned = {
  gap: Gap;
  on?: Day;
  // It is in its first gap again, because it was missed after the Concept was mastered.
  afterMiss?: boolean;
};

/** A pass or miss on a Part that was Due, with the gap before it. */
export type Reviewed = { gap: Gap; isPassed: boolean };

/** The review dates of a Concept that began with these Parts after its log, oldest entry first. There are none before it is mastered. */
export function reviewDatesFrom(parts: PartId[], log: Dated[], timeZone: string): ReviewDate[] {
  const { planned, everMastered, left } = replay(parts, log, timeZone);
  if (!everMastered) return [];
  return left.flatMap((part) => {
    const plan = planned.get(part);
    return plan ? [{ part, on: plan.on }] : [];
  });
}

/**
 * Every pass or miss on a Part that was Due, in a Review or in ordinary tutoring. Those
 * with a gap of 7 days are the first Reviews: the ones 7 days after a miss are left out.
 * After "I don't know this" the Concept starts over, so its Parts can have a first one again.
 */
export function reviewsFrom(parts: PartId[], log: Dated[], timeZone: string): Reviewed[] {
  return replay(parts, log, timeZone).reviews;
}

function replay(parts: PartId[], log: Dated[], timeZone: string) {
  const dayOf = dayIn(timeZone);
  const planned = new Map<PartId, Planned>();
  const reviews: Reviewed[] = [];
  const { said, everMastered, left } = timeline(parts, log);
  for (const { entry, everMastered } of said) {
    const day = dayOf(entry.at);
    if ("says" in entry) {
      const now = after(GAP_ON_WORD, day);
      for (const part of entry.parts) {
        if (entry.says === "i_dont_know_this") planned.delete(part);
        else if (now.on > (planned.get(part)?.on ?? 0)) planned.set(part, now);
      }
    } else if (entry.outcome !== "not_counted") {
      const { gap, on = Infinity, afterMiss } = planned.get(entry.part) ?? { gap: FIRST_GAP };
      const isPassed = entry.outcome === "pass";
      const isDue = everMastered && day >= on;
      if (isDue && !afterMiss) reviews.push({ gap, isPassed });
      if (!isPassed) planned.set(entry.part, { gap: FIRST_GAP, afterMiss: everMastered });
      else if (isDue) planned.set(entry.part, after(longerThan(gap), day));
      else planned.set(entry.part, { ...after(gap, day), afterMiss });
    }
  }
  return { planned, everMastered, reviews, left };
}

type Said = {
  entry: (Logged | Correction) & { at: number };
  // Whether its Concept had been mastered before it, since the last "I don't know this".
  everMastered: boolean;
};

/**
 * The answers and corrections in a log. Until a merge, each of the two Concepts had been mastered or
 * not by itself, so that its Parts keep their dates. A Part that was removed has no date, and a new
 * one gets its first by a pass. After a split, each half has what was said of its own Parts.
 */
function timeline(parts: PartId[], log: Dated[]): { said: Said[]; everMastered: boolean; left: PartId[] } {
  let said: Said[] = [];
  let everMastered = false;
  let standing = startOf(parts);
  for (const entry of log) {
    if ("joins" in entry) {
      const other = timeline(entry.joins.parts, entry.joins.log);
      const theirs = other.said.map((one) => ({ ...one, entry: inParts(one.entry, (part) => partAfter(entry.pairs, part)) }));
      said = [...said, ...theirs].toSorted((a, b) => a.entry.at - b.entry.at);
      everMastered ||= other.everMastered;
      standing = withJoined(standing, entry);
    } else {
      standing = withEntry(standing, entry);
      if ("splits" in entry) said = said.flatMap((one) => ofHalf(entry, one));
      else if (!("does" in entry)) said.push({ entry, everMastered });
      if ("says" in entry && entry.says === "i_dont_know_this") everMastered = false;
    }
    everMastered ||= standing.status === "mastered";
  }
  return { said, everMastered, left: standing.parts.map(({ id }) => id) };
}

/** What was said, as far as it is on the Parts of this half. */
function ofHalf(parting: Parting, one: Said): Said[] {
  const entry = onlyOn((id) => isInHalf(parting, id), one.entry);
  return entry ? [{ ...one, entry }] : [];
}

function after(gap: Gap, day: Day) {
  return { gap, on: day + gap };
}

function longerThan(gap: Gap): Gap {
  return LATER_GAPS.find((one) => one > gap) ?? gap;
}

/** The Parts that can be reviewed on this day: those that were missed, then those that are Due, the longest Due first. */
export function toReview(dates: ReviewDate[] = [], today: Day): ReviewDate[] {
  return dates.filter(({ on = today }) => on <= today).toSorted(longestDueFirst);
}

export function longestDueFirst(a: ReviewDate, b: ReviewDate) {
  if (a.on === undefined || b.on === undefined) return Number(b.on === undefined) - Number(a.on === undefined);
  return a.on - b.on;
}

/**
 * When a Concept with these dates is next to be reviewed: it is Due if one of its
 * Parts is. Otherwise a missed Part can be reviewed at any time, or it is the first
 * date to come.
 */
export function nextReview(dates: ReviewDate[] = [], today: Day): "due" | "missed" | Day | undefined {
  const days = dates.flatMap(({ on }) => on ?? []);
  if (days.some((on) => on <= today)) return "due";
  if (days.length < dates.length) return "missed";
  return days.length === 0 ? undefined : Math.min(...days);
}

// Fewer first Reviews say too little.
export const ENOUGH_REVIEWS = 30;
export const ENOUGH_PASSED = 0.8;

/** What the share of first Reviews passed says about mastery. With "too_few" passed, it may be too easy, or the first gap too long. */
export function verdictOn({ count, of }: { count: number; of: number }): "too_early" | "too_few" | "enough" {
  if (of < ENOUGH_REVIEWS) return "too_early";
  return count / of < ENOUGH_PASSED ? "too_few" : "enough";
}
