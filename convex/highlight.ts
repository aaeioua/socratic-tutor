/**
 * Where on a page the words of a Citation stand. The PDF's pieces of text have a
 * place but are sorted from top to bottom, across columns. LiteParse's own text has
 * the same letters in reading order, so the words are found there first.
 */
import { sure } from "./checks";
import { lettersIn, locate } from "./citations";
import { wordsIn } from "./pageReading";
import { placeIn } from "./quotePlaces";
import type { QuotePlace } from "./quotePlaces";
import type { Doc } from "./_generated/dataModel";

type Piece = Doc<"positions">["items"][number];
/** A piece of text, with where its letters start and end among those of the page. */
type Placed = { piece: Piece; start: number; end: number };

// How alike a paragraph and its lines are, from 0 for no word in common to 1 for the
// same words. On 42 pages of a scan, with phrases that the vision model had corrected,
// the least was 0.67.
const LEAST_ALIKE = 0.6;

// Limits for pages where the same few letters stand thousands of times.
const MOST_PLACES = 50;
const FARTHEST_LETTER = 50;
// What a new line, and a new column, count for at most when pieces are compared by how
// far apart they are, in points. Lines above each other are nearer than they look.
const NEW_LINE = 30;
const NEW_COLUMN = 100;
const ACROSS_LINES = 4;

/**
 * The pieces of text that hold the words, in reading order. If the vision model
 * corrected a misprint in them, those of its paragraph. There are none if the words
 * aren't on the page.
 */
export function piecesWith(words: string, page: Pick<Doc<"pages">, "text" | "vision">, pieces: Piece[]): Piece[] {
  const { letters } = lettersIn(page.text);
  const placed = inReadingOrder(letters, pieces);
  const wanted = lettersIn(words).letters;
  const start = wanted === "" ? -1 : letters.indexOf(wanted);
  const found = start < 0 ? [] : between(start, start + wanted.length, placed);
  if (found.length > 0) return found;
  const paragraph = paragraphWith(words, page.vision?.text ?? "") ?? paragraphWith(words, page.text);
  return paragraph === undefined ? [] : linesOf(paragraph, placed);
}

/**
 * The piece of text that a Concept's quote begins in, from where it stands in the page's texts. If only another
 * text than LiteParse's has it, that is the piece that the same letters, or else the most of its words, are in.
 */
export function pieceAt(places: QuotePlace[], page: Pick<Doc<"pages">, "text">, pieces: Piece[]): Piece | undefined {
  const { letters } = lettersIn(page.text);
  const placed = inReadingOrder(letters, pieces);
  // Where the very words are is surer than where another text says that they would be.
  const surestFirst = places.toSorted((a, b) => Number(b.text === page.text) - Number(a.text === page.text));
  for (const place of surestFirst) {
    const own = placeIn(place, page.text);
    const [first] = own ? between(...own, placed) : [];
    if (first) return first;
  }
  for (const { text, start, end } of places) {
    const { places: signs } = lettersIn(text);
    const [begin, finish] = [sure(signs[start]), sure(signs[end - 1]) + 1];
    const line = mostAlike(text.slice(begin, finish), linesOf(paragraphAt(text, begin, finish), placed));
    if (line) return line;
  }
  return undefined;
}

/** The line of a paragraph from which on the words are, as far as each is still there. They may go on in the next line. */
function mostAlike(words: string, lines: Piece[]) {
  const wanted = new Set(wordsIn(words));
  const shared = lines.map((_, i) => {
    const near = lines.slice(i, i + 2).flatMap(({ text }) => wordsIn(text));
    return new Set(near.filter((word) => wanted.has(word))).size;
  });
  const most = Math.max(...shared);
  // Of two that have the same words with the line after them, the later one has them itself.
  return most > 0 ? lines[shared.lastIndexOf(most)] : lines[0];
}

function between(start: number, end: number, placed: Placed[]) {
  return placed.filter((one) => one.start < end && one.end > start).map(({ piece }) => piece);
}

/** The paragraph of a Markdown text that holds the words, or all of those that they run over. */
function paragraphWith(words: string, text: string) {
  const place = locate(text, words);
  if (!place) return undefined;
  return paragraphAt(text, ...place);
}

function paragraphAt(text: string, start: number, end: number) {
  const next = text.indexOf("\n\n", end);
  return text.slice(Math.max(0, text.lastIndexOf("\n\n", start)), next < 0 ? undefined : next);
}

/** The pieces in a row that have the most words in common with a paragraph, if that is enough. */
function linesOf(paragraph: string, placed: Placed[]) {
  const wanted = wordsIn(paragraph);
  const known = new Set(wanted);
  const lines = placed
    .map((one) => ({ ...one, words: wordsIn(one.piece.text) }))
    .filter(({ words }) => words.length > 0)
    .map(({ start, end, words }) => ({ start, end, all: words.length, shared: words.filter((word) => known.has(word)).length }));

  let best = { alike: 0, start: 0, end: 0 };
  for (const [i, { start }] of lines.entries()) {
    let [all, shared] = [0, 0];
    for (const line of lines.slice(i, i + wanted.length)) {
      all += line.all;
      shared += line.shared;
      const alike = (2 * Math.min(shared, wanted.length)) / (all + wanted.length);
      if (alike > best.alike) best = { alike, start, end: line.end };
    }
  }
  return best.alike < LEAST_ALIKE ? [] : between(best.start, best.end, placed);
}

/** Gives each piece a place of its own among the page's letters. */
function inReadingOrder(letters: string, pieces: Piece[]): Placed[] {
  const placed: Placed[] = [];
  // Which of those has each letter.
  const owners: (Placed | undefined)[] = Array.from({ length: letters.length });
  // Before this, every place for the same letters is taken.
  const searchFrom = new Map<string, number>();
  const isFree = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (owners[i]) return false;
    return true;
  };
  // First those that can be in one place only, and then the longest, because a short
  // one is also found inside others.
  const surestFirst = pieces
    .map((piece) => ({ piece, own: lettersIn(piece.text).letters }))
    .filter(({ own }) => own !== "")
    .map((one) => ({ ...one, isSure: letters.indexOf(one.own) === letters.lastIndexOf(one.own) }))
    .toSorted((a, b) => Number(b.isSure) - Number(a.isSure) || b.own.length - a.own.length);
  for (const { piece, own } of surestFirst) {
    const starts: number[] = [];
    for (let at = letters.indexOf(own, searchFrom.get(own)); at >= 0 && starts.length < MOST_PLACES; at = letters.indexOf(own, at + 1)) {
      if (isFree(at, at + own.length)) starts.push(at);
    }
    searchFrom.set(own, starts[0] ?? letters.length);
    // Of several places, the one between the pieces that are around it on the page too.
    const distances = starts.map((start) => {
      const [before, after] = [nearest(owners, start - 1, -1), nearest(owners, start + own.length, 1)];
      return distance(piece, before) + distance(piece, after);
    });
    const start = starts[distances.indexOf(Math.min(...distances))];
    if (start === undefined) continue;
    const one = { piece, start, end: start + own.length };
    for (let i = one.start; i < one.end; i++) owners[i] = one;
    placed.push(one);
  }
  return placed.toSorted((a, b) => a.start - b.start);
}

/** The closest piece that has a place yet, going from a letter one way. */
function nearest(owners: (Placed | undefined)[], from: number, step: 1 | -1) {
  for (let i = 0; i < FARTHEST_LETTER; i++) {
    const owner = owners[from + i * step];
    if (owner) return owner.piece;
  }
  return undefined;
}

/** How unlikely it is that one of the pieces is read right after the other. */
function distance(a: Piece, b: Piece | undefined) {
  if (!b) return NEW_COLUMN;
  const across = Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width);
  const down = Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height);
  return Math.min(NEW_COLUMN, Math.min(NEW_LINE, across) + ACROSS_LINES * down);
}
