import { sure } from "./checks";
/**
 * Works out the number printed on each page. The PDF's own labels can be missing
 * or wrong: Judson's algebra says 5 where the page and the book's contents say 1.
 */

type Style = "arabic" | "roman";

/** A number at the top or bottom of a page, which may be its page number or anything else. */
type Seen = { style: Style; value: number };

type PageText = { height: number; textItems: { text: string; y: number; height: number }[] };

// The part of the page's height where a page number can be.
const EDGE = 0.12;
// A number counts if it and the numbers on this many pages nearby rise together.
const NEARBY = 10;
const FEWEST_TOGETHER = 3;
// Of all pages, how many must show their number before the numbers are believed.
const FEWEST_SHOWN = 1 / 3;

const NUMBER_AT_START = /^(\d{1,4}|[ivxl]+)(?=\s|$)/;
const NUMBER_AT_END = /(?<=^|\s)(\d{1,4}|[ivxl]+)$/;

export function numbersOn({ height, textItems }: PageText): Seen[] {
  return textItems
    .filter((item) => item.y + item.height < height * EDGE || item.y > height * (1 - EDGE))
    .flatMap(({ text }) => {
      // Some journals print "4 3 6" for 436.
      const line = text.trim().replaceAll(/(?<=\b\d) (?=\d\b)/g, "");
      return [NUMBER_AT_START.exec(line)?.[1], NUMBER_AT_END.exec(line)?.[1]];
    })
    .filter((found) => found !== undefined)
    .flatMap((found): Seen[] => {
      if (/^\d/.test(found)) return [{ style: "arabic", value: Number(found) }];
      const value = fromRoman(found);
      return value ? [{ style: "roman", value }] : [];
    });
}

/** Where a page's number stands against its place in the PDF, such as 22 pages behind. */
type Count = { style: Style; behind: number };

export function printedNumbers(pages: { label?: string; seen: Seen[] }[]): string[] {
  const labels = pages.map(({ label }) => label || undefined);
  const counts = countsShown(pages.map(({ seen }) => seen));
  const shown = pages.map((_, i) => counts[i] && numberAt(counts, i));

  const showing = shown.filter(Boolean).length;
  const believed = showing >= pages.length * FEWEST_SHOWN;
  const agreeing = shown.filter((number, i) => number && number === labels[i]).length;
  const labelsHold = labels.some(Boolean) && (!believed || agreeing >= showing / 2);

  const numbers = pages.map((_, i) => {
    if (labelsHold) return labels[i];
    return believed ? numberAt(counts, i) : undefined;
  });
  // In brackets if other pages have a number of their own, so that no two share one.
  const own = labelsHold || believed ? (n: number) => `[${n}]` : String;
  return numbers.map((number, i) => number ?? own(i + 1));
}

/** For each page that shows its number, the count it belongs to: its most common one nearby. */
function countsShown(pages: Seen[][]): (Count | undefined)[] {
  const shown = pages.map((seen, i) => {
    const counts = seen.map(({ style, value }) => ({ style, behind: i + 1 - value }));
    // By a name, so that a number shown twice on a page counts once.
    return new Map(counts.map((count) => [`${count.style} ${count.behind}`, count]));
  });
  return shown.map((counts, i) => {
    const pagesWith = new Map<string, number>();
    for (const near of shown.slice(Math.max(0, i - NEARBY), i + NEARBY + 1)) {
      for (const name of near.keys()) pagesWith.set(name, (pagesWith.get(name) ?? 0) + 1);
    }
    // Where two counts meet, each has only a part of the pages around. A number
    // that fits a few others by chance has far fewer.
    const enough = Math.max(FEWEST_TOGETHER, Math.max(...pagesWith.values()) / 2);
    const [best] = [...counts].sort(([a], [b]) => sure(pagesWith.get(b)) - sure(pagesWith.get(a)));
    return best && sure(pagesWith.get(best[0])) >= enough ? best[1] : undefined;
  });
}

/** Counts on from the pages around it when a page shows no number, as on a chapter's first. */
function numberAt(counts: (Count | undefined)[], i: number): string | undefined {
  const before = counts.slice(0, i + 1).findLast(Boolean);
  const after = counts[i] ?? counts.slice(i).find(Boolean);
  const valueFrom = (count?: Count) => (count ? i + 1 - count.behind : 0);

  // Page 1 often shows no number, so the pages after it say where it is.
  const count = valueFrom(after) >= 1 ? after : before;
  const value = valueFrom(count);
  if (!count || value < 1) return undefined;
  return count.style === "roman" ? toRoman(value) : String(value);
}

const ROMAN: [string, number][] = [
  ["c", 100],
  ["xc", 90],
  ["l", 50],
  ["xl", 40],
  ["x", 10],
  ["ix", 9],
  ["v", 5],
  ["iv", 4],
  ["i", 1],
];

function toRoman(value: number) {
  let text = "";
  for (const [digits, worth] of ROMAN) {
    while (value >= worth) {
      text += digits;
      value -= worth;
    }
  }
  return text;
}

/** Its value, or undefined if the letters aren't a number. */
function fromRoman(text: string) {
  let value = 0;
  let rest = text;
  for (const [digits, worth] of ROMAN) {
    while (rest.startsWith(digits)) {
      value += worth;
      rest = rest.slice(digits.length);
    }
  }
  return toRoman(value) === text ? value : undefined;
}
