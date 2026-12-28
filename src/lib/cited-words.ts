import { lettersIn } from "../../convex/citations";

/** A text or a whole formula, in the order they are read. One without a node is written by the browser, as the number of a list's entry. */
export type Leaf<Node> = { node?: Node; text: string };

/** The part of a text, from one sign up to another, that belongs to the cited words. */
export type Marked<Node> = { node: Node; from: number; to: number };

/** Where the words of a Citation stand, or those that a text ends with. As on the server, only their letters and digits count. */
export function findWords<Node>(leaves: Leaf<Node>[], words: string, isAtEnd = false): Marked<Node>[] {
  const wanted = lettersIn(words).letters;
  let letters = "";
  const all = leaves.map(({ node, text }) => {
    const own = lettersIn(text);
    const start = letters.length;
    letters += own.letters;
    return { node, text, places: own.places, start };
  });
  const start = isAtEnd ? letters.length - wanted.length : 0;
  const from = wanted === "" ? -1 : letters.indexOf(wanted, start);
  if (from === -1) return [];
  const to = from + wanted.length;
  return all.flatMap(({ node, text, places, start }) => {
    const [first, last] = [Math.max(from - start, 0), Math.min(to - start, places.length) - 1];
    const [begin, end] = [places[first], places[last]];
    if (!node || first > last || begin === undefined || end === undefined) return [];
    // To its edges if the words go on beyond them, so that no gap is left before a formula.
    return [{ node, from: from < start ? 0 : begin, to: to > start + places.length ? text.length : end + 1 }];
  });
}
