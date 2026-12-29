/**
 * The form of the tutor's reply. A hidden first line says how the Learner's
 * message was judged, and a hidden last line holds the question that the reply
 * asks:
 *
 *   <judge>{"check": "...", "misjudged": false, "pages": "enough", "missing": "", "missing_chapter": "", "kind": "right"}</judge>
 *   The reply.
 *   <asked part="1">{"question": "...", "expects": "..."}</asked>
 *
 * If the tutor needs more of the book first, this comes in place of the reply:
 *
 *   <find>{"search": ["...", "..."]}</find>
 *
 * It is read loosely, because a model doesn't always write whole tags or JSON.
 */
import { fieldsIn } from "./bookContents";
import { sure } from "./checks";
import { KINDS } from "./policy";
import type { Asked, Kind } from "./policy";

/**
 * How a message was judged, and whether the tutor now finds that it judged an
 * earlier answer wrongly, with that answer's first words if it gave them.
 */
export type Judgement = { kind: Kind; misjudged: boolean; misjudgedAnswer?: string };

/** What the Learner asked about and isn't on their map, with the title of the Chapter that covers it if the tutor gave one. */
export type Missing = { idea: string; chapter?: string };

/** What the tutor wants to see before it replies. */
export type Lookup =
  // Without words, it goes by the Learner's own.
  | { by: "search"; words: string[] }
  // By their printed numbers.
  | { by: "pages"; numbers: string[] }
  // To go on to in this Thread.
  | { by: "concept"; name: string };

/** For one message. */
export const MAX_LOOKUPS = 2;

// At the start of a reply, the judge line may have lost its first tag.
const JUDGE_START = `(?:<judge\\b[^>]*>|^\\s*(?=\\{\\s*"check"))`;
// All that the line holds up to its last brace. "kind" comes last in it.
const JUDGE = new RegExp(
  `${JUDGE_START}((?:(?!</judge)[^])*?"kind"\\s*:\\s*"(\\w+)"[^<}\\n]*\\})`,
  "gi",
);
const HIDDEN = new RegExp(
  // A judge line that isn't closed ends with its line.
  `(?:${JUDGE_START}[^]*?(?:</judge>|"kind"\\s*:\\s*"\\w+"[^<}\\n]*\\}[ \\t]*\\n|$)|<find\\b[^]*?(?:</find>|$)|<asked\\b[^]*?(?:</asked>|$))`,
  "gi",
);
// Tags of the app that a model may copy or leave over.
const STRAY = /<\/?(?:judge|find|asked|reply|tutor|turn)\s*>/gi;
// Stands where one was. No model writes this character.
const GAP = "\0";
const GAPS = `\\s*${GAP}[\\s${GAP}]*`;
const TAGS = ["<judge>", "</judge>", "<find>", "</find>", "<asked ", "<asked>", "</asked>", "<reply>", "</reply>"];
const LAST_TAG = /\s*<[^<>\s]*$/;
const FIRST_OF_JUDGE = '{"check"';
// A name has 8 words at most. Longer text is no name.
const LONGEST_NAME = 100;
// What a model may write in place of leaving a field empty.
const NOTHING = /^(?:none|null|n\/a|-)?$/i;

/** What the Learner sees of a reply, or of as much of it as there is so far. */
export function visibleIn(text: string): string {
  if (FIRST_OF_JUDGE.startsWith(text.replaceAll(/\s/g, ""))) return "";
  const visible = text
    .replaceAll(HIDDEN, GAP)
    .replaceAll(STRAY, GAP)
    .replaceAll(new RegExp(`^${GAPS}|${GAPS}$`, "g"), "")
    .replaceAll(new RegExp(GAPS, "g"), "\n\n");
  const [start] = LAST_TAG.exec(visible) ?? [];
  // It may become a hidden line with the next piece of text.
  const isTag = start !== undefined && TAGS.some((tag) => tag.startsWith(start.trim().toLowerCase()));
  return isTag ? visible.slice(0, -start.length) : visible;
}

/** The judgement, once its line is whole. */
export function judgementIn(text: string): Judgement | undefined {
  const [, line, kind] = [...text.matchAll(JUDGE)].at(-1) ?? [];
  if (!line || !isKind(kind)) return undefined;
  if (!/"misjudged"\s*:\s*true/.test(line)) return { kind, misjudged: false };
  const answer = fieldIn(line, "misjudged_answer");
  return { kind, misjudged: true, ...(answer && { misjudgedAnswer: answer }) };
}

/** What a finished reply says is missing on the map, if it says so. */
export function missingIn(text: string): Missing | undefined {
  const line = [...text.matchAll(JUDGE)].at(-1)?.[1] ?? "";
  const [idea = "", chapter = ""] = ["missing", "missing_chapter"].map((name) => (fieldIn(line, name) ?? "").trim().replaceAll(/\s+/g, " "));
  if (NOTHING.test(idea) || idea.length > LONGEST_NAME) return undefined;
  return { idea, ...(!NOTHING.test(chapter) && { chapter }) };
}

/** A text in a judge line. */
function fieldIn(line: string, name: string) {
  const [, value] = new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(line) ?? [];
  return value === undefined ? undefined : unescaped(value);
}

function isKind(kind: string | undefined): kind is Kind {
  return KINDS.some((known) => known === kind);
}

/** The line that a reply would have begun with, for one that has none. */
export function judgeLine({ kind, misjudged }: Judgement) {
  return `<judge>{"check": "none needed", "misjudged": ${misjudged}, "pages": "enough", "missing": "", "missing_chapter": "", "kind": "${kind}"}</judge>`;
}

/**
 * What the tutor wants to look up in place of replying, if it does and may, after
 * the lookups it has had for this message. While the text is still being written,
 * this says only that it will.
 */
export function lookupIn(text: string, before: Lookup["by"][]): Lookup | undefined {
  if (before.length >= MAX_LOOKUPS) return undefined;
  const [, line] = /<find\b[^>]*>([^]*?)(?:<\/find>|$)/i.exec(text) ?? [];
  if (line !== undefined) {
    const { search, pages, concept } = fieldsIn(line);
    if (typeof concept === "string") return { by: "concept", name: concept };
    const numbers = textsIn(pages);
    return numbers.length > 0 ? { by: "pages", numbers } : { by: "search", words: textsIn(search) };
  }
  const [, pages] = /"pages"\s*:\s*"(\w+)"/.exec([...text.matchAll(JUDGE)].at(-1)?.[1] ?? "") ?? [];
  // Whether the book has it can't be told from what the tutor was given.
  const guesses = pages === "not_in_book" && !before.includes("search");
  return guesses || pages === "look_up" ? { by: "search", words: [] } : undefined;
}

/** What the model wrote in place of a reply, without what it may have made up about the answer. */
export function untilFind(text: string) {
  return text.replace(/(<\/find>)[^]*$/i, "$1");
}

function textsIn(list: unknown): string[] {
  const all: unknown[] = Array.isArray(list) ? list : [list];
  return all
    .filter((one) => typeof one === "string" || typeof one === "number")
    .map((one) => String(one).trim())
    .filter((one) => one !== "");
}

/** The question that a finished reply asks, if it asks one that tests the Learner. */
export function askedIn(text: string): Asked | undefined {
  const [, tag, line] = [...text.matchAll(/<asked\b([^>]*)>([^]*?)(?:<\/asked>|$)/gi)].at(-1) ?? [];
  const [, question, expects] =
    /"question"\s*:\s*"([^]*?)"\s*,\s*"expects"\s*:\s*"([^]*)"\s*\}?\s*$/.exec(line ?? "") ?? [];
  if (!question?.trim()) return undefined;
  const [, part] = /part\s*=\s*"?(\d+)/.exec(sure(tag)) ?? [];
  return {
    part: part === undefined ? undefined : Number(part) - 1,
    question: unescaped(question),
    expects: unescaped(sure(expects)),
  };
}

/**
 * The text of a JSON string. In place of JSON.parse, because models write maths
 * such as \frac with one backslash, which JSON takes for a control character.
 */
function unescaped(text: string) {
  return text.replaceAll(/\\(?:u([0-9a-fA-F]{4})|n(?![a-z])|([\\"/]))/g, (_all, code?: string, sign?: string) =>
    code ? String.fromCharCode(Number.parseInt(code, 16)) : (sign ?? "\n"),
  );
}
