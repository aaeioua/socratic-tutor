/** Whether a value is an object, whose fields are still to be checked. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The fields of an object that came as JSON, each still to be checked. */
export function fieldsOf(value: unknown) {
  if (!isRecord(value)) throw new Error("This JSON isn't an object.");
  return value;
}
