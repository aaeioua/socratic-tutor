/** Puts the blocks of a text, such as its paragraphs, together into the numbered pieces that stand in for a PDF's pages. */
import { sentenceStarts, withoutFormulas } from "./citations";
import { headingsIn, plainTitle } from "./headings";

/** A piece of a text, with the heading that it stands under, if there is one. */
export type Piece = { text: string; heading?: string };

/** A paragraph, a list or the like, or a heading with its level. */
export type Block = { text: string; level?: number };

// In characters, about as much as a printed page.
export const LENGTH = 3500;
// From so many on, a new piece begins at any heading. Shorter ones would tell the tutor too little.
const SHORTEST = 1200;

/** Which blocks go into each piece. */
export function grouped<Some extends Block>(blocks: Some[]): Some[][] {
  // The headings that split a text at the top always begin a piece, because its Chapters may be named after them.
  const levels = blocks.flatMap(({ level }) => level ?? []);
  const top = [1, 2, 3, 4, 5, 6].find((level) => levels.filter((one) => one === level).length > 1) ?? 0;
  const groups: Some[][] = [];
  let current: Some[] = [];
  const lengthOf = (some: Some[]) => some.reduce((sum, { text }) => sum + text.length, 0);

  const end = () => {
    if (current.length > 0) groups.push(current);
    current = [];
  };

  for (const block of blocks) {
    const hasText = current.some(({ level }) => level === undefined);
    if (block.level !== undefined) {
      if (hasText && (block.level <= top || lengthOf(current) >= SHORTEST)) end();
    } else if (hasText && lengthOf(current) + block.text.length > LENGTH) {
      // A heading goes with what it is about.
      const last = current.findLastIndex(({ level }) => level === undefined);
      const kept = current.splice(last + 1);
      end();
      current = kept;
    }
    current.push(block);
  }
  end();
  return groups;
}

/** Gives each piece the heading that it stands under. */
export function piecesFrom(texts: string[]): Piece[] {
  let heading: string | undefined;
  return texts.map((text) => {
    const titles = headingsIn(text);
    const first = titles[0]?.index === 0 ? titles[0] : undefined;
    const piece = { text, heading: first ? plainTitle(first.title) || heading : heading };
    heading = plainTitle(titles.at(-1)?.title ?? "") || heading;
    return piece;
  });
}

/** Cuts a text without blocks: after a sentence, or else between words, or else anywhere, but in no formula. */
export function cutUp(text: string): string[] {
  const parts: string[] = [];
  let left = text;
  while (left.length > LENGTH) {
    const start = left.slice(0, LENGTH);
    const words = [...withoutFormulas(start).matchAll(/\s(?=\S)/g)].map(({ index }) => index + 1);
    const at = sentenceStarts(start).findLast((at) => at > LENGTH / 2) ?? words.findLast((at) => at > LENGTH / 2) ?? LENGTH;
    // Not between the halves of a sign that takes two places.
    const end = /[\uD800-\uDBFF]/.test(left.charAt(at - 1)) ? at - 1 : at;
    parts.push(left.slice(0, end).trimEnd());
    left = left.slice(end);
  }
  return [...parts, left];
}
