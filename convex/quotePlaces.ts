/**
 * Where on its page the quote of a Concept begins. It was found by its letters in one of the page's texts,
 * which may be LiteParse's, the vision model's, or one from before the page was read again. It may run on to the next page.
 */
import { sure } from "./checks";
import { lettersIn } from "./citations";
import type { Doc } from "./_generated/dataModel";
import { bestText } from "./pageReading";
import { sameLetters } from "./quote";

type Texts = Pick<Doc<"pages">, "text" | "vision" | "earlier">;

/** A text of the page, and from which of its letters up to which the quote stands there, as far as it is on this page. */
export type QuotePlace = { text: string; start: number; end: number };

/** Words to find in what the Learner reads of a page. They stand there first, or with `isAtEnd` as the last ones. */
export type WordsShown = { words: string; isAtEnd: boolean };

/** Where the quote stands in each of the page's texts that has it, the best text first. */
export function placesOfQuote(words: string, page: Texts, next: Texts | null): QuotePlace[] {
  const wanted = lettersIn(words).letters;
  if (wanted === "") return [];
  const after = next ? textsOf(next).map((text) => lettersIn(text).letters) : [];
  return textsOf(page).flatMap((text) => {
    const { letters } = lettersIn(text);
    const start = letters.indexOf(wanted);
    if (start >= 0) return [{ text, start, end: start + wanted.length }];
    for (let here = Math.min(wanted.length - 1, letters.length); here > 0; here--) {
      const runsOn = letters.endsWith(wanted.slice(0, here)) && after.some((one) => one.startsWith(wanted.slice(here)));
      if (runsOn) return [{ text, start: letters.length - here, end: letters.length }];
    }
    return [];
  });
}

function textsOf(page: Texts) {
  return [...new Set([bestText(page).text, page.text, ...(page.earlier ?? [])])];
}

/** The letters of another text of the page that stand where the quote does, if they can be told. */
export function placeIn({ text, start, end }: QuotePlace, other: string): [start: number, end: number] | null {
  return text === other ? [start, end] : sameLetters([start, end], lettersIn(text).letters, lettersIn(other).letters);
}

/** The words that stand in place of the quote in the text that the Learner reads, if they lead to that place and no other. */
export function wordsShown(places: QuotePlace[], shown: string): WordsShown | undefined {
  const { letters, places: signs } = lettersIn(shown);
  for (const place of places) {
    const own = placeIn(place, shown);
    if (!own) continue;
    const [start, end] = own;
    const words = shown.slice(sure(signs[start]), sure(signs[end - 1]) + 1);
    if (letters.indexOf(letters.slice(start, end)) === start) return { words, isAtEnd: false };
    if (end === letters.length) return { words, isAtEnd: true };
  }
  return undefined;
}
