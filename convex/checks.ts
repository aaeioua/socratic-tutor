/**
 * A value that the code around the call rules out to be missing. Fails where it is
 * missing after all, not later, where nobody could tell why.
 */
export function sure<Value>(value: Value) {
  if (value === null || value === undefined) throw new Error("A value is missing that has to be there.");
  return value;
}

/** Whether a value is an object, whose fields are still to be checked. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The time that a date in JSON stands for, if it is one. */
export function timeIn(value: unknown) {
  const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
}

/** The fields of an object that came as JSON, each still to be checked. */
export function fieldsOf(value: unknown) {
  if (!isRecord(value)) throw new Error("This JSON isn't an object.");
  return value;
}

/** Whether an allowance returns by the time that a yes holds until. The same one is told with times that differ by seconds. */
export const isCovered = (returns: number, holdsUntil: number) => returns <= holdsUntil + 60_000;
