/**
 * What a model is asked about a Chapter, and what is made of its replies. The
 * model finds the Concepts. Where its quotes stand, which pages belong to a
 * Concept and which links fit together is worked out here.
 */
import type { Id } from "./_generated/dataModel";
import {
  type BookPage,
  type Entry,
  headingsOf,
  jsonIn,
  lettersOf,
  type OutlineEntry,
  shortened,
  tidy,
} from "./bookContents";
import { type Asked, conceptsPrompt, type Section } from "./conceptPrompt";
import { withoutMarkers } from "./markers";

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
type Match = { concept: Id<"concepts"> } & Taught;

/** A new Concept, by its place in the list, or one that is on the map already. */
type End = number | Id<"concepts">;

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
// A shorter quote could stand anywhere.
const FEWEST_LETTERS = 6;
const FEWEST_PARTS = 2;
const MOST_PARTS = 4;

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

/** The entries of an outline that stand below a Chapter, with that Chapter. */
function withChapters<Chapter extends Entry>(outline: OutlineEntry[], book: Chapter[]) {
  let last: Chapter | undefined;
  return outline.flatMap(({ level, title: long, pageIndex }) => {
    const title = tidy(long);
    const firstPage = pageIndex + 1;
    const around = book.filter((one) => one.firstPage <= firstPage && firstPage <= one.lastPage);
    const itself = around.find((one) => one.firstPage === firstPage && one.title === title);
    // A page where one Chapter ends and the next begins is in both.
    last = itself ?? around.find((one) => one === last) ?? around[0];
    return last && !itself ? [{ level, title, firstPage, chapter: last }] : [];
  });
}

/**
 * Which of a Chapter's pages still to do go into the next request, and the page
 * to go on from after it, if they don't all fit. They are split where a section
 * begins. That page may hold the end of the one before, so it goes into both.
 */
export function nextStretch(pages: BookPage[], sections: Section[]): { pages: BookPage[]; next?: number } {
  // How much text comes before each page, and then how much there is in all.
  const before = [0];
  for (const page of pages) before.push(before.at(-1)! + asParsed(page).text.length);
  const total = before.at(-1)!;
  if (total <= LONGEST_STRETCH || pages.length === 1) return { pages };

  const fits = (i: number) => before[i + 1]! <= LONGEST_STRETCH;
  const even = total / Math.ceil(total / LONGEST_STRETCH);
  const [best] = pages
    .map((_, i) => i)
    // Not too soon, because each stretch costs a request and is asked for several Concepts.
    .filter((i) => before[i]! >= even / 2 && fits(i))
    .filter((i) => sections.some(({ firstPage }) => firstPage === pages[i]!.n))
    .sort((a, b) => Math.abs(before[a]! - even) - Math.abs(before[b]! - even));
  if (best !== undefined) return { pages: pages.slice(0, best + 1), next: pages[best]!.n };
  // A page that is too long by itself still has to be read.
  const end = Math.max(1, pages.findIndex((_, i) => !fits(i)));
  return { pages: pages.slice(0, end), next: pages[end]!.n };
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
  const answer = (jsonIn(reply) ?? {}) as Record<string, unknown>;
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
  const isStart = pages[0]!.n === chapter.firstPage;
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
    place: { page: place?.page.n ?? given[0]!.n, at: place?.at ?? 0 },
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

/** They may run on to the next page. Line breaks, marks and case don't count. */
function placesIn(words: string, pages: BookPage[]) {
  const wanted = plainLetters(words);
  if (wanted.length < FEWEST_LETTERS) return [];
  const letters = pages.map(({ text }) => plainLetters(text));
  return pages.flatMap((page, i) => {
    const at = (letters[i]! + (letters[i + 1] ?? "").slice(0, wanted.length)).indexOf(wanted);
    return at < 0 || at >= letters[i]!.length ? [] : [{ page, at }];
  });
}

/** Also without raised and lowered text's tags and LaTeX's commands, and with joined letters such as "ﬁ" apart. */
function plainLetters(text: string) {
  return lettersOf(text.replace(/<\/?su[bp]>|\\[a-z]+/gi, "").normalize("NFKD"));
}

/**
 * Says of one link after another whether it may join those on the map: not if it
 * would close a loop with them or repeats one. One that may counts for the next.
 */
export function linkCheck(onMap: { concept: Id<"concepts">; prerequisite: Id<"concepts"> }[]) {
  const needs = new Map<Id<"concepts">, Set<Id<"concepts">>>();
  const add = (concept: Id<"concepts">, prerequisite: Id<"concepts">) =>
    needs.set(concept, (needs.get(concept) ?? new Set()).add(prerequisite));
  const isBuiltOn = (concept: Id<"concepts">, other: Id<"concepts">) => {
    // A set goes on to what is added to it on the way, and holds each Concept once.
    const seen = new Set([concept]);
    for (const one of seen) for (const next of needs.get(one) ?? []) seen.add(next);
    return seen.has(other);
  };
  for (const { concept, prerequisite } of onMap) add(concept, prerequisite);
  return (concept: Id<"concepts">, prerequisite: Id<"concepts">) => {
    if (needs.get(concept)?.has(prerequisite) || isBuiltOn(prerequisite, concept)) return false;
    add(concept, prerequisite);
    return true;
  };
}

/** Asks for the few things that make up each Concept, one list for each. */
export function partsRequest(concepts: { name: string; can: string }[]): Request<string[][]> {
  const text = `Split each Concept into the 2 to 4 parts a learner could get right or wrong separately. A part is a short phrase of at most 12 words, such as "why any two cosets have the same size". Together the parts must cover the "Can ..." sentence and nothing beyond it. Put them in teaching order. Write maths as plain Unicode, not LaTeX.

${concepts.map(({ name, can }, i) => `c${i + 1}: ${name}. ${can}`).join("\n")}

Return {"concepts": [{"id": "c1", "parts": ["...", "..."]}, ...]}, with every Concept.`;

  return {
    text,
    read(reply) {
      const { concepts: split } = (jsonIn(reply) ?? {}) as Record<string, unknown>;
      if (!Array.isArray(split)) return null;
      const lists = concepts.map((_, i) => {
        const found: unknown = split.find((one) => isRecord(one) && one.id === `c${i + 1}`);
        return isRecord(found) && Array.isArray(found.parts) ? found.parts.filter(isText) : [];
      });
      const isRight = ({ length }: string[]) => FEWEST_PARTS <= length && length <= MOST_PARTS;
      return lists.every(isRight) ? lists : null;
    },
  };
}

/** Whether a link says that one Concept can't be understood without the other, and why. */
function isNeeded(link: unknown): link is Record<string, unknown> & { why: string; quote: string } {
  return isRecord(link) && link.strength === "must" && isText(link.why) && isText(link.quote);
}

/** What a list in a reply holds, or nothing if it is no list. */
function listOf(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}
