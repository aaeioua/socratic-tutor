/**
 * What a model is asked about a Chapter, and what is made of its replies. The
 * model finds the Concepts. Where its quotes stand and which pages belong to a
 * Concept is worked out here.
 */
import type { Id } from "./_generated/dataModel";
import { fieldsIn, headingsOf, lettersOf, shortened, withChapters } from "./bookContents";
import type { BookPage, Entry, OutlineEntry } from "./bookContents";
import { conceptsPrompt, PART_RULES } from "./conceptPrompt";
import type { Asked, OnMap, Section } from "./conceptPrompt";
import { withoutMarkers } from "./markers";
import { isRecord, sure } from "./checks";
import { mostTokens } from "./model";

/** Where a Chapter teaches a Concept. */
type Taught = {
  // The quote, and the page it stands on if it stands anywhere in the Chapter.
  words: string;
  page?: number;
  // What the tutor will be given.
  pages: number[];
};

export type FoundConcept = { name: string; can: string } & Taught;

/** A Concept on the map that the Chapter teaches too. */
type Match = { concept: OnMap["_id"] } & Taught;

/** A new Concept, by its place in the list, or one that is on the map already. */
type End = number | OnMap["_id"];

/** A Concept needs another. */
type FoundLink = { concept: End; prerequisite: End; reason: string; quote: string };

/** A new Concept needs an idea from an earlier Chapter's section. */
type EarlierLink<Chapter extends Entry> = {
  concept: number;
  idea: string;
  section: Section<Chapter>;
  reason: string;
  quote: string;
};

export type Found<Chapter extends Entry> = {
  matched: Match[];
  concepts: FoundConcept[];
  links: FoundLink[];
  earlier: EarlierLink<Chapter>[];
  // The Concepts that waiting links lead to. An idea that none covers isn't here.
  reliedOn: { links: Id<"links">[]; concept: End }[];
};

// So many sections of earlier Chapters are listed at most, or only the Chapters and higher levels.
const MAX_EARLIER = 400;
// A longer Chapter is read in stretches of so many characters at most. Maths came to 2.1 characters
// a token, so this is about 120,000 tokens, which leaves room for the outline, the map and the
// reply in the 200,000 that a model takes.
const LONGEST_STRETCH = 250_000;
// The fewest characters that a token has been, and the least of a small context that goes to the pages, however long the map is.
const DENSEST = 2.1;
const LEAST_FOR_PAGES = 0.25;
// A shorter quote could stand anywhere.
const FEWEST_LETTERS = 6;
const FEWEST_PARTS = 2;
const MOST_PARTS = 4;

/** How many characters of pages go into one request at most, beside a text of this length, for a model with so much context. */
export function longestStretch(context: number | undefined, beside: number) {
  if (context === undefined) return LONGEST_STRETCH;
  const all = mostTokens(context) * DENSEST;
  return Math.min(LONGEST_STRETCH, Math.floor(Math.max(all - beside, all * LEAST_FOR_PAGES)));
}

/** The sections of the earlier Chapters and of this one, whose pages these are. */
export function sectionsUpTo<Chapter extends Entry>(
  chapter: Chapter,
  book: Chapter[],
  outline: OutlineEntry[],
  pages: BookPage[],
): Section<Chapter>[] {
  const inOutline = withChapters(outline, book);
  const inside = inOutline.filter((entry) => entry.chapter === chapter);
  const before = inOutline.filter((entry) => entry.chapter.firstPage < chapter.firstPage);
  const entries = [
    ...shortened(before, MAX_EARLIER),
    ...(inside.length > 0 ? inside : headingsOf(pages.map(asParsed)).map(({ page, ...heading }) => ({ ...heading, firstPage: page, chapter }))),
  ];
  return book
    .filter(({ kind, firstPage }) => kind === "chapter" && firstPage <= chapter.firstPage)
    .flatMap((chapter) => [
      { level: 0, title: chapter.title, firstPage: chapter.firstPage, chapter },
      ...entries.filter((entry) => entry.chapter === chapter),
    ])
    .map((section, i) => ({ id: `s${i + 1}`, ...section }));
}

/**
 * Which of a Chapter's pages still to do go into the next request, and the page
 * to go on from after it, if they don't all fit. They are split where a section
 * begins. That page may hold the end of the one before, so it goes into both.
 */
export function nextStretch(pages: BookPage[], sections: Section[], longest = LONGEST_STRETCH): { pages: BookPage[]; next?: number } {
  // How much text comes before each page, and then how much there is in all.
  const before = [0];
  for (const page of pages) before.push(sure(before.at(-1)) + asParsed(page).text.length);
  const total = sure(before.at(-1));
  if (total <= longest || pages.length === 1) return { pages };

  const fits = (i: number) => sure(before[i + 1]) <= longest;
  const even = total / Math.ceil(total / longest);
  const [best] = pages
    .map((_, i) => i)
    // Not too soon, because each stretch costs a request and is asked for several Concepts.
    .filter((i) => sure(before[i]) >= even / 2 && fits(i))
    .filter((i) => sections.some(({ firstPage }) => firstPage === sure(pages[i]).n))
    .sort((a, b) => Math.abs(sure(before[a]) - even) - Math.abs(sure(before[b]) - even));
  if (best !== undefined) return { pages: pages.slice(0, best + 1), next: sure(pages[best]).n };
  // A page that is too long by itself still has to be read.
  const end = Math.max(1, pages.findIndex((_, i) => !fits(i)));
  return { pages: pages.slice(0, end), next: sure(pages[end]).n };
}

/**
 * A page as LiteParse read it. The vision model may be reading the Chapter at the
 * same time, and what is worked out from this stays the same from try to try, so
 * a reply that was kept still fits.
 */
function asParsed({ parsed, ...page }: BookPage): BookPage {
  return { ...page, text: parsed ?? page.text };
}

/** What a request says, and how to read the reply: null if it makes no sense. */
type Request<Result> = { text: string; read: (reply: string) => Result | null };

export function conceptsRequest<Chapter extends Entry>(asRead: Asked<Chapter>): Request<Found<Chapter>> {
  const pages = asRead.pages.map((page) => ({
    ...page,
    text: withoutMarkers(page.text),
    parsed: page.parsed && withoutMarkers(page.parsed),
  }));
  const asked = { ...asRead, pages };
  return { text: conceptsPrompt(asked), read: (reply) => foundIn(reply, asked) };
}

function foundIn<Chapter extends Entry>(reply: string, asked: Asked<Chapter>): Found<Chapter> | null {
  const { chapter, sections, pages, map, waiting } = asked;
  const answer = fieldsIn(reply);
  const { matched, concepts, links, earlier, relied_on } = answer;
  if (!Array.isArray(concepts) || !Array.isArray(links) || !concepts.every(isWhole)) return null;
  // Taken for empty, they would put a Concept on the map twice, or drop links for good.
  if (map.length > 0 && !Array.isArray(matched)) return null;
  if (waiting.length > 0 && !Array.isArray(relied_on)) return null;
  const matches = map.flatMap(({ _id }, i) => {
    const match = listOf(matched).find(({ id }) => id === `m${i + 1}`);
    return match ? [{ concept: _id, ...taughtIn(match, asked).taught }] : [];
  });
  // A later stretch may hold only exercises, but a Chapter teaches something from its start.
  const isStart = sure(pages[0]).n === chapter.firstPage;
  if (concepts.length + matches.length === 0 && isStart) return null;

  const inBookOrder = concepts
    .map((concept) => {
      const { place, taught } = taughtIn(concept, asked);
      return { id: concept.id, place, found: { name: concept.name, can: concept.shows, ...taught } };
    })
    .sort((a, b) => a.place.page - b.place.page || a.place.at - b.place.at);
  // What each ID in the reply stands for. A Concept without one can't be linked.
  const ends = new Map<unknown, End>([
    ...inBookOrder.flatMap(({ id }, i) => (isText(id) ? [[id, i] as const] : [])),
    ...map.map(({ _id }, i) => [`m${i + 1}`, _id] as const),
  ]);
  const isNew = (end?: End) => typeof end === "number";
  const isTaught = (end: End) => isNew(end) || matches.some(({ concept }) => concept === end);
  return {
    matched: matches,
    concepts: inBookOrder.map(({ found }) => found),
    links: links.filter(isNeeded).flatMap(({ from, to, why, quote }) => {
      const [prerequisite, concept] = [ends.get(from), ends.get(to)];
      if (prerequisite === undefined || concept === undefined) return [];
      // The Chapter says nothing new of two that were on the map, or of what an untaught one needs.
      if (!(isNew(prerequisite) || isNew(concept)) || !isTaught(concept)) return [];
      return [{ concept, prerequisite, reason: why, quote }];
    }),
    earlier: listOf(earlier).filter(isNeeded).flatMap(({ name, section: id, needed_by, why, quote }) => {
      const section = sections.find((one) => one.id === id && one.chapter !== chapter);
      if (!section || !isText(name) || !Array.isArray(needed_by)) return [];
      return [...new Set(needed_by)]
        .map((id) => ends.get(id))
        .filter(isNew)
        .map((concept) => ({ concept, idea: name, section, reason: why, quote }));
    }),
    reliedOn: waiting.flatMap(({ links }, i) => {
      const concept = ends.get(listOf(relied_on).find(({ pid }) => pid === `p${i + 1}`)?.concept);
      return concept === undefined ? [] : [{ links, concept }];
    }),
  };
}

type WholeConcept = Record<string, unknown> & { name: string; shows: string };

function isWhole(concept: unknown): concept is WholeConcept {
  return isRecord(concept) && isText(concept.name) && isText(concept.shows);
}

/** Where a Chapter teaches a Concept, from what the model says of it: its section, pages and quote. */
function taughtIn<Chapter extends Entry>(
  { section: sectionId, pages: listed, quote }: Record<string, unknown>,
  { chapter, sections, pages }: Asked<Chapter>,
) {
  const words = isText(quote) ? quote : "";
  const isListed = ({ n }: BookPage) => Array.isArray(listed) && listed.map(Number).includes(n);
  const found = placesOf(words, pages);
  const onListed = found.find(({ page }) => isListed(page));
  const place = onListed ?? found[0];

  let given: BookPage[];
  if (onListed) given = pages.filter(isListed);
  else if (place) given = pages.filter(({ n }) => n === place.page.n || n === place.page.n + 1);
  else {
    const inChapter = sections.filter((one) => one.chapter === chapter);
    const section = inChapter.find((one) => one.id === sectionId);
    given = section ? pagesOf(section, inChapter, pages) : [];
    // The section may be unknown, or in another stretch of the Chapter.
    if (given.length === 0) given = pages;
  }
  return {
    place: { page: place?.page.n ?? sure(given[0]).n, at: place?.at ?? 0 },
    taught: { words, page: place?.page.n, pages: given.map(({ n }) => n) },
  };
}

/**
 * The pages from a section's heading to the next one that isn't below it. The
 * page with that one may hold the end of this section, so it is included.
 */
function pagesOf(section: Section, inChapter: Section[], pages: BookPage[]) {
  const next = inChapter
    .slice(inChapter.indexOf(section) + 1)
    .find(({ level }) => level <= section.level);
  const last = next?.firstPage ?? Infinity;
  return pages.filter(({ n }) => section.firstPage <= n && n <= last);
}

/**
 * Every page that these words begin on, and how far down. A reply that was kept
 * may quote a page as it was before the vision model read it.
 */
function placesOf(words: string, pages: BookPage[]) {
  const places = placesIn(words, pages);
  return places.length > 0 ? places : placesIn(words, pages.map(asParsed));
}

/** The page that these words begin on. As when a Chapter's Concepts are found, one that the Concept was said to be on comes first. */
export function pageWith(words: string, pages: BookPage[], listed: number[]) {
  const found = placesOf(words, pages).map(({ page }) => page.n);
  return found.find((n) => listed.includes(n)) ?? found[0];
}

/** They may run on to the next page. Line breaks, marks and case don't count. */
function placesIn(words: string, pages: BookPage[]) {
  const wanted = plainLetters(words);
  if (wanted.length < FEWEST_LETTERS) return [];
  const letters = pages.map(({ text }) => plainLetters(text));
  return pages.flatMap((page, i) => {
    const at = (sure(letters[i]) + (letters[i + 1] ?? "").slice(0, wanted.length)).indexOf(wanted);
    return at < 0 || at >= sure(letters[i]).length ? [] : [{ page, at }];
  });
}

/** Also without raised and lowered text's tags and LaTeX's commands, and with joined letters such as "ﬁ" apart. */
function plainLetters(text: string) {
  return lettersOf(text.replaceAll(/<\/?su[bp]>|\\[a-z]+/gi, "").normalize("NFKD"));
}

/** Asks for the few things that make up each Concept, one list for each. */
export function partsRequest(concepts: { name: string; can: string }[]): Request<string[][]> {
  const text = `Split each Concept into the 2 to 4 parts a learner could get right or wrong separately. ${PART_RULES} Write maths as plain Unicode, not LaTeX.

${concepts.map(({ name, can }, i) => `c${i + 1}: ${name}. ${can}`).join("\n")}

Return {"concepts": [{"id": "c1", "parts": ["...", "..."]}, ...]}, with every Concept.`;

  return {
    text,
    read(reply) {
      const { concepts: split } = fieldsIn(reply);
      if (!Array.isArray(split)) return null;
      const lists = concepts.map((_, i) => {
        const found: unknown = split.find((one) => isRecord(one) && one.id === `c${i + 1}`);
        return isRecord(found) ? partsIn(found.parts) : null;
      });
      return lists.every((parts) => parts !== null) ? lists : null;
    },
  };
}

/** The Parts in a reply, or null if they are too few or too many. */
export function partsIn(value: unknown) {
  const parts = Array.isArray(value) ? value.filter(isText) : [];
  return FEWEST_PARTS <= parts.length && parts.length <= MOST_PARTS ? parts : null;
}

/** Whether a link says that one Concept can't be understood without the other, and why. */
function isNeeded(link: unknown): link is Record<string, unknown> & { why: string; quote: string } {
  return isRecord(link) && link.strength === "must" && isText(link.why) && isText(link.quote);
}

/** What a list in a reply holds, or nothing if it is no list. */
function listOf(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}
