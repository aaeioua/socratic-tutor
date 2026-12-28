// The headings in a page's text, which is Markdown. The page uses this as well.

export type Heading = { level: number; title: string; index: number };

const HEADING = /^(#{1,6})\s+(\S.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// Commands that only say how letters are set.
const LETTER_STYLES = /\\(?:math|text|operator)[a-z]*\b|\\(?:left|right|displaystyle|quad|qquad)\b/g;
const MAX_SHORT = 60;

/** Every heading, and where its line begins. A comment in code isn't one. */
export function headingsIn(text: string): Heading[] {
  const found: Heading[] = [];
  let fence: string | undefined;
  let index = 0;
  for (const line of text.split("\n")) {
    const before = fence;
    fence = fenceAfter(line, before);
    const [, signs, title] = (!before && !fence && HEADING.exec(line)) || [];
    if (signs && title) found.push({ level: signs.length, title, index });
    index += line.length + 1;
  }
  return found;
}

/** Whether a text ends inside code between fences. */
export function endsInCode(text: string) {
  let fence: string | undefined;
  for (const line of text.split("\n")) fence = fenceAfter(line, fence);
  return fence !== undefined;
}

/** The marks that began the code that goes on after a line, if any does. */
function fenceAfter(line: string, fence?: string) {
  const [, marks = "", after = ""] = FENCE.exec(line) ?? [];
  if (fence === undefined) return marks || undefined;
  return marks.startsWith(fence) && after.trim() === "" ? undefined : fence;
}

/** A heading without its markup, as the Learner reads it where nothing is typeset. */
export function plainTitle(title: string) {
  return title
    .replaceAll(LETTER_STYLES, "")
    .replaceAll(/\\([a-zA-Z]+)/g, "$1")
    .replaceAll(/<\/?(?:su[bp]|u|br)\s*\/?>/g, "")
    // An underscore stays inside a name, as in "read_text".
    .replaceAll(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])|[*`$\\{}|<>~^]/gu, "")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** A title that is short enough to stand in a sentence, in place of a page number. */
export function shortTitle(title: string) {
  const plain = plainTitle(title);
  if (plain.length <= MAX_SHORT) return plain;
  const cut = plain.slice(0, MAX_SHORT);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), MAX_SHORT / 2)).trim()}…`;
}
