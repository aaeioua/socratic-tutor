/** The lines of a page that a Citation points to, as the Learner reads them inside the Thread. */
import { lettersIn, locate, sentenceStarts, withoutFormulas } from "./citations";
import { sure } from "./checks";
import type { Doc } from "./_generated/dataModel";
import { endsInCode } from "./headings";
import { bestText } from "./pageReading";

// How much stands on each side of the cited words at least, in characters: about two sentences.
const AROUND = 150;
// How much farther a sentence may begin or end before it is cut.
const FARTHEST = 600;
// So many letters in a row tell a place on a page, and how far from the cited words they may stand.
const ANCHOR = 12;
const FARTHEST_ANCHOR = 200;

/**
 * The cited words as they stand in a page's best text, and that text around them. If the
 * vision model corrected a misprint in the words, it is their sentence. Null if they
 * aren't on the page.
 */
export function quoteOf(words: string, page: Pick<Doc<"pages">, "text" | "vision">) {
  const { text } = bestText(page);
  const place = locate(text, words) ?? sentencesLike(words, page.text, text);
  if (!place) return null;
  const [start, end] = place;
  const [begin, finish] = [Math.max(0, start - AROUND), Math.min(text.length, end + AROUND)];
  // Looked for from the words outwards, because each try reads the text again.
  const cutsAround = (places: number[]) => [
    places.findLast((at) => at <= begin && canCut(text, at)) ?? 0,
    places.find((at) => at >= finish && canCut(text, at)) ?? text.length,
  ] as const;
  let [from, to] = cutsAround(sentenceStarts(text));
  let [before, after] = ["", ""];
  // Some text has no sentences, such as a list of numbers.
  if (begin - from > FARTHEST || to - finish > FARTHEST) {
    const [first, last] = cutsAround([...withoutFormulas(text).matchAll(/(?<=\s)\S/g)].map(({ index }) => index));
    if (begin - from > FARTHEST && first > from) [from, before] = [first, "… "];
    if (to - finish > FARTHEST && last < to) [to, after] = [last, " …"];
  }
  return { words: text.slice(start, end), quote: before + text.slice(from, to).trim() + after };
}

/**
 * Where a text has the sentences that hold the words in another reading of the same
 * page. The letters next to the words, or in them, show the place if both have them.
 */
function sentencesLike(words: string, other: string, text: string): [start: number, end: number] | null {
  const wanted = lettersIn(words).letters;
  const from = lettersIn(other).letters;
  const { letters, places } = lettersIn(text);
  const first = wanted === "" ? -1 : from.indexOf(wanted);
  if (first < 0) return null;
  const last = first + wanted.length;
  // Where some letters of the other reading are in this one, if they are in each only once.
  const placeOf = (at: number) => {
    const some = from.slice(at, at + ANCHOR);
    const isSure = some.length === ANCHOR && [from, letters].every((all) => all.indexOf(some) === all.lastIndexOf(some));
    const found = isSure ? letters.indexOf(some) : -1;
    return found < 0 ? undefined : found - at;
  };
  let [start, end]: (number | undefined)[] = [];
  for (let i = 0; i <= FARTHEST_ANCHOR && start === undefined; i++) start = placeOf(first - i);
  for (let i = 0; i <= FARTHEST_ANCHOR && end === undefined; i++) end = placeOf(last - ANCHOR + i);
  if (start === undefined || end === undefined) return null;
  start += first;
  end += last - 1;
  if (end < start || end - start > 2 * wanted.length + ANCHOR) return null;
  const [begins, ends] = [places[start], places[end]];
  if (begins === undefined || ends === undefined) return null;
  const starts = [0, ...sentenceStarts(text)];
  const sentence = sure(starts.findLast((at) => at <= begins));
  return [sentence, sentence + text.slice(sentence, starts.find((at) => at > ends)).trimEnd().length];
}

/** Whether a text can be cut there: not inside code or a table, nor inside words in italics or bold. */
function canCut(text: string, at: number) {
  if (endsInCode(text.slice(0, at))) return false;
  const before = withoutFormulas(text.slice(0, at)).split(/\n\s*\n/).at(-1) ?? "";
  if (/^\s*\|/m.test(before)) return false;
  // The stars that begin the entries of a list, and those that stand for themselves, open nothing.
  const stars = before.replaceAll(/^\s*\* |\\\*/gm, "").match(/\*+/g) ?? [];
  return stars.reduce((sum, { length }) => sum + length, 0) % 2 === 0 && stars.length % 2 === 0;
}
