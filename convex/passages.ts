// Sizes tried on two books. See prototype/search.
const WORDS = 200;
const SHARED = 40;
// Shorter pages, such as a part's title, would come first in a search and explain nothing.
const FEWEST_WORDS = 15;

/**
 * Cuts a page's text into the pieces that search finds. Each shares words with the next. A text's own pieces are
 * never too short: a note of a few words is all that the Learner wrote there.
 */
export function passagesIn(page: string, fewest = FEWEST_WORDS): string[] {
  const words = page
    .replaceAll(/<\/?su[bp]>/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < fewest) return [];

  const passages: string[] = [];
  for (let start = 0; ; start += WORDS - SHARED) {
    passages.push(words.slice(start, start + WORDS).join(" "));
    if (start + WORDS >= words.length) return passages;
  }
}
