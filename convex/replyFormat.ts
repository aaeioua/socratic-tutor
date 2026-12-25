/**
 * The form of the tutor's reply. A hidden first line says how the Learner's
 * message was judged, and a hidden last line holds the question that the reply
 * asks:
 *
 *   <judge>{"check": "...", "misjudged": false, "kind": "right"}</judge>
 *   The reply.
 *   <asked part="1">{"question": "...", "expects": "..."}</asked>
 *
 * It is read loosely, because a model doesn't always write whole tags or JSON.
 */
import { type Asked, type Kind, KINDS } from "./policy";

/** How a message was judged, and whether the tutor now finds that it judged an earlier answer wrongly. */
export type Judgement = { kind: Kind; misjudged: boolean };

// At the start of a reply, the judge line may have lost its first tag.
const JUDGE_START = `(?:<judge\\b[^>]*>|^\\s*(?=\\{\\s*"check"))`;
// All that the line holds up to its last brace. "kind" comes last in it.
const JUDGE = new RegExp(
  `${JUDGE_START}((?:(?!</judge)[^])*?"kind"\\s*:\\s*"(\\w+)"[^<}\\n]*\\})`,
  "gi",
);
const HIDDEN = new RegExp(
  // A judge line that isn't closed ends with its line.
  `(?:${JUDGE_START}[^]*?(?:</judge>|"kind"\\s*:\\s*"\\w+"[^<}\\n]*\\}[ \\t]*\\n|$)|<asked\\b[^]*?(?:</asked>|$))`,
  "gi",
);
// Tags of the app that a model may copy or leave over.
const STRAY = /<\/?(?:judge|asked|reply|tutor|turn)\s*>/gi;
// Stands where one was. No model writes this character.
const GAP = "\0";
const GAPS = `\\s*${GAP}[\\s${GAP}]*`;
const TAGS = ["<judge>", "</judge>", "<asked ", "<asked>", "</asked>", "<reply>", "</reply>"];
const LAST_TAG = /\s*<[^<>\s]*$/;
const FIRST_OF_JUDGE = '{"check"';

/** What the Learner sees of a reply, or of as much of it as there is so far. */
export function visibleIn(text: string): string {
  if (FIRST_OF_JUDGE.startsWith(text.replace(/\s/g, ""))) return "";
  const visible = text
    .replace(HIDDEN, GAP)
    .replace(STRAY, GAP)
    .replace(new RegExp(`^${GAPS}|${GAPS}$`, "g"), "")
    .replace(new RegExp(GAPS, "g"), "\n\n");
  const [start] = LAST_TAG.exec(visible) ?? [];
  // It may become a hidden line with the next piece of text.
  const isTag = start !== undefined && TAGS.some((tag) => tag.startsWith(start.trim().toLowerCase()));
  return isTag ? visible.slice(0, -start.length) : visible;
}

/** The judgement, once its line is whole. */
export function judgementIn(text: string): Judgement | undefined {
  const [, line, kind] = [...text.matchAll(JUDGE)].at(-1) ?? [];
  if (!line || !isKind(kind)) return undefined;
  return { kind, misjudged: /"misjudged"\s*:\s*true/.test(line) };
}

function isKind(kind: string | undefined): kind is Kind {
  return KINDS.some((known) => known === kind);
}

/** The line that a reply would have begun with, for one that has none. */
export function judgeLine({ kind, misjudged }: Judgement) {
  return `<judge>{"check": "none needed", "misjudged": ${misjudged}, "kind": "${kind}"}</judge>`;
}

/** The question that a finished reply asks, if it asks one that tests the Learner. */
export function askedIn(text: string): Asked | undefined {
  const [, tag, line] = [...text.matchAll(/<asked\b([^>]*)>([^]*?)(?:<\/asked>|$)/gi)].at(-1) ?? [];
  const [, question, expects] =
    /"question"\s*:\s*"([^]*?)"\s*,\s*"expects"\s*:\s*"([^]*)"\s*\}?\s*$/.exec(line ?? "") ?? [];
  if (!question?.trim()) return undefined;
  const [, part] = /part\s*=\s*"?(\d+)/.exec(tag!) ?? [];
  return {
    part: part === undefined ? undefined : Number(part) - 1,
    question: unescaped(question),
    expects: unescaped(expects!),
  };
}

/**
 * The text of a JSON string. In place of JSON.parse, because models write maths
 * such as \frac with one backslash, which JSON takes for a control character.
 */
function unescaped(text: string) {
  return text.replace(/\\(?:u([0-9a-fA-F]{4})|n(?![a-z])|([\\"/]))/g, (_all, code?: string, sign?: string) =>
    code ? String.fromCharCode(parseInt(code, 16)) : (sign ?? "\n"),
  );
}
