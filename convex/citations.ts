/**
 * The Citations in a reply. The tutor writes each as [p. 126 "a few words from
 * that page"], or [S2 p. 126 "..."] if there are several Sources. The Learner sees
 * only (p. 126). The words, checked here, say whether that is the right page and
 * where on it to look. They don't show that the page supports the sentence. A text has no
 * page numbers, so there the Learner sees the heading above the words instead.
 */
import type { Id } from "./_generated/dataModel";
import { sure } from "./checks";
import { headingsIn, shortTitle } from "./headings";

/** A page that the tutor was given in the Thread. */
export type GivenPage = {
  source: Id<"sources">;
  // What the tutor knows the Source by, if there are several.
  tag?: string;
  n: number;
  printed: string;
  // What a place in a text goes by where it begins. A page of a PDF has none.
  heading?: string;
  // The vision model's, also from before it was read again, and LiteParse's, because any may be what the tutor saw.
  texts: string[];
};

export type Citation = {
  source: Id<"sources">;
  page: number;
  words: string;
  // Whether the words are on that page.
  found: boolean;
  // The one that it follows, as far as it goes before it.
  sentence: string;
};

// One without a number of its own is known by its place in the file, as in [12].
const NUMBER = `\\[[^\\]\\s]+\\]|[^\\s"“”()[\\],;:]+`;
const START = `[[(](?:(S\\d+),?\\s+)?pp?\\.\\s*`;
// What may follow, such as a second page or the name of a theorem. It isn't checked, so it isn't shown.
const MORE = `(?:[,;&]|and\\b)[^\\])"“”\\n]{0,60}`;
const AFTER_WORDS = `[^\\])"“”\\n]{0,60}`;
const CITATION = new RegExp(
  `(\\s*)${START}(${NUMBER})(?:[\\s,:]*["“]([^]{0,300}?)["”]${AFTER_WORDS}|\\s*(?:${MORE})?)[\\])]`,
  "g",
);
// Stands unseen at both ends of a heading, so that no other words in brackets are taken for a Citation.
export const MARK = "\u2063";
/** How the Learner sees each one: the nth in a reply belongs to the nth of its `citations`. */
export const SHOWN_CITATION = new RegExp(`\\(p\\. (?:\\[[^\\]\\s]+\\]|[^\\s()]+)\\)|\\(${MARK}[^${MARK}\\n]+${MARK}\\)`, "g");
// Two in one pair of brackets, each with words of its own.
const TWO = new RegExp(`(${START}(?:${NUMBER})[\\s,:]*["“][^"“”]{0,300}["”])\\s*[,;]\\s*(?=(?:S\\d+,?\\s+)?pp?\\.)`, "g");
// Without words from the page, only this makes it one. "(p.d.f.)" isn't.
const PAGE_NUMBER = /\d|^[ivxlc]+$/i;
const OTHER_WAY = `[^\\])"“\\n]{0,40}\\b(?:pp?\\.|pages?)\\s*(?:\\[[^\\]\\s]+\\])?[^\\])"“\\n]{0,20}["“]`;
// Whatever is wrong with one, it ends with its paragraph, so that the reply goes on after it.
const IN_PARAGRAPH = `(?:(?!\\n\\s*\\n)[^])`;
// One written in some other way, or never closed. In round brackets it may be a sentence like any other.
const UNREADABLE = new RegExp(`\\s*\\[${OTHER_WAY}${IN_PARAGRAPH}{0,600}?(?:["”]${AFTER_WORDS}[\\])]|(?=\\n\\s*\\n))`, "g");
// The start of one that may become whole with the next piece of text.
const STARTED = new RegExp(
  `\\s*[[(](?:(?:S\\d*)?,?\\s*(?:p|pp|pp?\\.\\s*(?:\\[?[^\\s"“”()[\\]]*\\]?)[\\s,:]*(?:${MORE}|an?)?)?|${OTHER_WAY}(?:(?!["”]${AFTER_WORDS}[\\])])${IN_PARAGRAPH}){0,600})$`,
);
// What the tutor is asked for at least.
const MIN_WORDS = 4;
const FORMULA = /\$\$[^]*?\$\$|\$[^$\n]+\$/g;
// After a full stop, unless it ends one of these, or at the end of a line.
const NEXT_SENTENCE = /(?<=[.!?])(?<!\b(?:e\.g|i\.e|cf|vs|resp|thm|prop|fig|ex|eq|p)\.)\s+|\n/gi;

/** Reads what the Learner sees of a reply, and its Citations, against the pages that the tutor was given. */
export function citationReader(given: GivenPage[]) {
  // A growing reply is read again and again.
  const known = new Map<string, ReturnType<typeof placeOf>>();
  const check = (tag: string | undefined, number: string, words: string) => {
    const name = JSON.stringify([tag, number, words]);
    if (!known.has(name)) known.set(name, placeOf({ tag, number, words }, given));
    return known.get(name);
  };

  return (reply: string): { shown: string; citations: Citation[] } => {
    const written = reply.replaceAll(TWO, "$1] [");
    const citations: Citation[] = [];
    let shown = "";
    // Without the page numbers.
    let said = "";
    let end = 0;
    for (const { 0: mark, 1: space = "", 2: tag, 3: number, 4: words = "", index } of written.matchAll(CITATION)) {
      const place = check(tag, sure(number), words);
      if (!place && words === "" && !PAGE_NUMBER.test(sure(number))) continue;
      const before = written.slice(end, index).replaceAll(UNREADABLE, "");
      shown += before;
      said += before;
      end = index + mark.length;
      // A line that ends before it still has to.
      if (space.includes("\n") || place) shown += space || " ";
      if (!place) continue;
      const { page, found } = place;
      // In the form that `SHOWN_CITATION` finds.
      const { heading } = page;
      shown += heading ? `(${MARK}${headingAt(sure(page.texts[0]), heading, words)}${MARK})` : `(p. ${page.printed})`;
      citations.push({ source: page.source, page: page.n, words, found, sentence: lastSentence(said) });
    }
    return { shown: shown + written.slice(end).replaceAll(UNREADABLE, "").replace(STARTED, ""), citations };
  };
}

/** The page that a Citation is to, which its words may correct, or undefined if the tutor was never given it. */
function placeOf({ tag, number, words }: { tag?: string; number: string; words: string }, given: GivenPage[]) {
  const ofSource = (page: GivenPage) => !tag || !page.tag || page.tag === tag;
  const numbered = (one: string) =>
    given.filter((page) => ofSource(page) && page.printed.toLowerCase() === one.toLowerCase());
  // As in 126-127, unless a page has that for its number.
  const range = number.split(/[-–]/).map(numbered);
  const whole = numbered(number);
  const cited = whole.length > 0 || range.some((pages) => pages.length === 0) ? whole : range.flat();
  // Fewer words may be on any page.
  const others = words.trim().split(/\s+/).length < MIN_WORDS ? [] : [...given.filter(ofSource), ...given];
  const page = [...cited, ...others].find(({ texts }) =>
    texts.some((text) => locate(text, words)),
  );
  if (page) return { page, found: true };
  return cited[0] && { page: cited[0], found: false };
}

/** The heading that some words of a text stand under, or the one that it begins under. */
export function headingAt(text: string, beginning: string, words: string) {
  const [start] = locate(text, words) ?? [];
  const above = start === undefined ? undefined : headingsIn(text).findLast(({ index }) => index <= start);
  return (above && shortTitle(above.title)) || beginning;
}

/** The sentence that a text ends with, together with the formulas on lines of their own after it. */
function lastSentence(text: string) {
  const plain = withoutFormulas(text);
  return text.slice(sentenceStarts(text).findLast((at) => /[^\s$.,;:]/.test(plain.slice(at)))).trim();
}

/** Where each sentence or line of a text begins, but for the first. */
export function sentenceStarts(text: string) {
  return [...withoutFormulas(text).matchAll(NEXT_SENTENCE)].map((gap) => gap.index + gap[0].length);
}

/** A text of the same length, because the full stops and line breaks in a formula end nothing. */
export function withoutFormulas(text: string) {
  return text.replaceAll(FORMULA, (formula) => "$".repeat(formula.length));
}

/**
 * Where the words stand in a page's text, from their first letter to after their
 * last, or null. Only letters and digits count, so line breaks, hyphens, markup
 * and the signs in formulas make no difference.
 */
export function locate(text: string, words: string): [start: number, end: number] | null {
  const wanted = lettersIn(words).letters;
  const { letters, places } = lettersIn(text);
  const at = wanted === "" ? -1 : letters.indexOf(wanted);
  return at < 0 ? null : [sure(places[at]), sure(places[at + wanted.length - 1]) + 1];
}

/** The letters and digits of a text, and where in it each one stands. */
export function lettersIn(text: string) {
  // LaTeX's commands and the tags of raised, lowered and underlined letters aren't words.
  const bare = text.replaceAll(/\\[a-zA-Z]+|<\/?(?:su[bp]|u)>/g, (found) => " ".repeat(found.length));
  let letters = "";
  const places: number[] = [];
  let at = 0;
  for (const sign of bare) {
    // Takes joined letters and accents apart.
    const plain = sign.normalize("NFKD").toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");
    letters += plain;
    for (let i = 0; i < plain.length; i++) places.push(at);
    at += sign.length;
  }
  return { letters, places };
}
