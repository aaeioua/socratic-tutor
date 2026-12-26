/**
 * The rules for when each Part of a mastered Concept is Due for Review. They work the
 * dates out from the log, in the Learner's time zone. Nothing here knows the database
 * or the time.
 */
import { sure } from "./checks";
import { startOf, withEntry } from "./mastery";
import type { Correction, Logged } from "./mastery";
import type { PartId } from "./policy";

/** A day on a calendar, as the number of days from 1 January 1970 to it. */
export type Day = number;

/** An entry of the log that counts, with its time. */
export type Dated = (Logged | Correction) & { at: number };

/** The day from which a Part is Due. Without one, it was missed and hasn't been passed since, so it can be reviewed at any time. */
export type ReviewDate = { part: PartId; on?: Day };

// In days. After the last, the gap stays the same.
const FIRST_GAP = 7;
const GAPS = [FIRST_GAP, 30, 90, 180];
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
type Planned = { gap: number; on?: Day };

/** The review dates of a Concept with these Parts after its log, oldest entry first. There are none before it is mastered. */
export function reviewDatesFrom(parts: PartId[], log: Dated[], timeZone: string): ReviewDate[] {
  const dayOf = dayIn(timeZone);
  const planned = new Map<PartId, Planned>();
  let standing = startOf(parts);
  // Since the last "I don't know this".
  let everMastered = false;
  for (const entry of log) {
    standing = withEntry(standing, entry);
    const day = dayOf(entry.at);
    if ("says" in entry) {
      if (entry.says === "i_dont_know_this") {
        planned.clear();
        everMastered = false;
      } else {
        const now = after(GAP_ON_WORD, day);
        for (const part of entry.parts) {
          if (now.on > (planned.get(part)?.on ?? 0)) planned.set(part, now);
        }
      }
    } else if (entry.outcome === "miss") {
      planned.set(entry.part, { gap: FIRST_GAP });
    } else if (entry.outcome === "pass") {
      const { gap, on = Infinity } = planned.get(entry.part) ?? { gap: FIRST_GAP };
      planned.set(entry.part, after(everMastered && day >= on ? longerThan(gap) : gap, day));
    }
    everMastered ||= standing.status === "mastered";
  }
  if (!everMastered) return [];
  return parts.flatMap((part) => {
    const plan = planned.get(part);
    return plan ? [{ part, on: plan.on }] : [];
  });
}

function after(gap: number, day: Day) {
  return { gap, on: day + gap };
}

function longerThan(gap: number) {
  return GAPS.find((one) => one > gap) ?? gap;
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
