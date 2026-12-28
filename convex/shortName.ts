export const MAX_NAME_LENGTH = 200;

/** What a Source is called, from what is written somewhere. */
export function shortName(written: string) {
  const name = written.replaceAll(/\s+/g, " ").trim();
  return name.slice(0, MAX_NAME_LENGTH).trim() || "Untitled";
}
