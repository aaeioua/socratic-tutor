"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { lettersOf } from "../../convex/bookContents";
import { sure } from "../../convex/checks";
import { locate } from "../../convex/citations";
import { headingsIn, plainTitle } from "../../convex/headings";
import { MOST_PIECES } from "../../convex/kinds";
import { BookText } from "@/components/book-text";
import { NotFound } from "@/components/quote";
import { Button } from "@/components/ui/button";
import type { Cited } from "@/lib/reader";

type Contents = FunctionReturnType<typeof api.textBook.contents>;

/** What is shown at once: a Chapter, or a stretch of a long one, by its first and last piece. */
type Stretch = { first: number; last: number };

// How long the Learner has to stop scrolling before their place is kept.
const SETTLED_MS = 150;

type TextBookProps = {
  source: Id<"sources">;
  name: string;
  /** How many pieces the text is kept in, once it has been read. */
  pieceCount?: number;
  /** The piece at the top of the view, and how far through it: 4.5 is halfway through the fourth. */
  place: number;
  /** The Citation that opened it, whose words are marked. */
  cited?: Cited;
  onMove: (place: number) => void;
};

/** A Source that is a text, one Chapter at a time. */
export function TextBook({ source, name, pieceCount, place: asked, cited, onMove }: TextBookProps) {
  const contents = useQuery(api.textBook.contents, pieceCount === undefined ? "skip" : { source });
  if (pieceCount === undefined || !contents) {
    return (
      <p role="status" className="p-6 text-muted-foreground">
        {pieceCount === undefined ? "The text shows here once it has been read." : "Opening the text…"}
      </p>
    );
  }
  // The file may have been replaced by a shorter one.
  const place = Math.max(1, Math.min(asked, pieceCount + 1));
  return <Reader {...{ source, name, place, contents, cited, onMove }} stretches={stretchesOf(contents, pieceCount)} />;
}

/** Each begins where a Chapter does. What comes before the first Chapter is one too. */
function stretchesOf(contents: Contents, count: number): Stretch[] {
  const starts = [...new Set([1, ...contents.map(({ piece }) => piece)])].toSorted((a, b) => a - b);
  return starts.flatMap((start, i) => {
    const end = (starts[i + 1] ?? count + 1) - 1;
    return Array.from({ length: Math.ceil((end - start + 1) / MOST_PIECES) }, (_, k) => {
      const first = start + k * MOST_PIECES;
      return { first, last: Math.min(end, first + MOST_PIECES - 1) };
    });
  });
}

type ReaderProps = Pick<TextBookProps, "source" | "name" | "place" | "cited" | "onMove"> & {
  contents: Contents;
  stretches: Stretch[];
};

function Reader({ source, name, place, contents, stretches, cited, onMove }: ReaderProps) {
  const at = Math.max(0, stretches.findLastIndex(({ first }) => first <= place));
  const stretch = sure(stretches[at]);
  const pieces = useQuery(api.textBook.pieces, { source, ...stretch });
  const scroller = useRef<HTMLDivElement>(null);
  // Where the view was last scrolled to or found. Only a place from elsewhere scrolls it.
  const shown = useRef<number>(undefined);
  const shownCitation = useRef<Cited>(undefined);
  // The heading that the Learner chose: a new object each time.
  const [chosen, setChosen] = useState<Entry>();
  const isHere = pieces !== undefined;

  useLayoutEffect(() => {
    if (!pieces) return;
    // Each Citation is gone to once. After that, the text is where the Learner takes it.
    const isNew = cited !== undefined && cited !== shownCitation.current;
    if (shown.current === place && !isNew) return;
    const view = sure(scroller.current);
    const n = Math.min(Math.floor(place), stretch.last);
    const piece = view.querySelector<HTMLElement>(`[data-piece="${n}"]`);
    if (!piece) return;
    const topOf = (element: Element) => element.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
    // Once the Learner has scrolled away from it, the text opens where they left off.
    const mark = isNew && cited.page === place ? piece.querySelector("mark") : null;
    const heading = chosen?.piece === place ? headingIn(piece, pieces.find((one) => one.n === n)?.text ?? "", chosen) : undefined;
    // With some of the text above the words in view.
    if (mark) view.scrollTo(0, topOf(mark) - view.clientHeight / 3);
    else view.scrollTo(0, topOf(heading ?? piece) + (heading ? 0 : (place - n) * piece.offsetHeight));
    shown.current = place;
    shownCitation.current = cited;
  }, [pieces, place, chosen, cited, stretch.last]);

  // A new function each time, which mustn't stop the wait below.
  const move = useRef(onMove);
  useEffect(() => void (move.current = onMove), [onMove]);
  useEffect(() => {
    if (!isHere) return;
    const view = sure(scroller.current);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = placeIn(view);
        if (now === undefined || now === shown.current) return;
        shown.current = now;
        move.current(now);
      }, SETTLED_MS);
    };
    view.addEventListener("scroll", onScroll);
    return () => {
      clearTimeout(timer);
      view.removeEventListener("scroll", onScroll);
    };
  }, [isHere]);

  function goTo(piece: number, entry?: Entry) {
    shown.current = undefined;
    setChosen(entry && { ...entry });
    onMove(piece);
  }

  const [before, after] = [stretches[at - 1], stretches[at + 1]];
  const citedPiece = pieces?.find(({ n }) => n === cited?.page);
  const isFound = cited !== undefined && citedPiece !== undefined && locate(citedPiece.text, cited.words) !== null;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-3 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
        {contents.length > 0 && <GoTo contents={contents} onChoose={(entry) => goTo(entry.piece, entry)} />}
        <Button variant="ghost" size="icon" aria-label="Back in the text" disabled={!before} onClick={() => before && goTo(before.first)}>
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="icon" aria-label="On in the text" disabled={!after} onClick={() => after && goTo(after.first)}>
          <ChevronRight />
        </Button>
      </div>
      {cited && citedPiece && !isFound && (
        <div role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          <NotFound isText />
        </div>
      )}
      <div
        ref={scroller}
        role="document"
        aria-label="The text"
        // So that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A region that scrolls has to take the focus.
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto bg-background p-6 outline-none max-md:p-4"
      >
        {!pieces && (
          <p role="status" className="text-muted-foreground">
            Opening the text…
          </p>
        )}
        {pieces?.map(({ n, text }) => (
          <section key={n} data-piece={n} className="pb-4">
            <Piece text={text} words={isFound && n === cited.page ? cited.words : undefined} />
          </section>
        ))}
        {pieces && after && (
          <Button variant="outline" onClick={() => goTo(after.first)}>
            Read on
          </Button>
        )}
      </div>
    </div>
  );
}

// Typesetting takes a while, and scrolling changes nothing in it.
const Piece = memo(BookText);

/** The piece at the top of the view, and how far through it. */
function placeIn(view: HTMLElement) {
  const top = view.getBoundingClientRect().top;
  const pieces = [...view.querySelectorAll<HTMLElement>("[data-piece]")];
  const piece = pieces.find((one) => one.getBoundingClientRect().bottom > top) ?? pieces.at(-1);
  if (!piece) return undefined;
  const box = piece.getBoundingClientRect();
  // Never quite 1, which would be the next piece.
  const through = Math.max(0, Math.min((top - box.top) / box.height, 0.999));
  return Number(piece.dataset.piece) + Math.round(through * 1000) / 1000;
}

/** A heading in the list to go to one, and how many before it in its piece have the same title. */
type Entry = { piece: number; title: string; isInside: boolean; nth: number };

/** The place of a heading in its piece. It is told by the text, because typeset maths holds its letters more than once. */
function headingIn(piece: HTMLElement, text: string, { title, nth }: Entry) {
  const wanted = lettersOf(title);
  const same = [...headingsIn(text).entries()].filter(([, one]) => lettersOf(plainTitle(one.title)) === wanted);
  const at = same[nth]?.[0];
  // One in a list or a quote isn't among those that the text is split at.
  const all = [...piece.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((one) => !one.closest("li, blockquote"));
  return at === undefined ? undefined : all[at];
}

function entriesOf(contents: Contents): Entry[] {
  const seen = new Map<string, number>();
  return contents
    .flatMap(({ title, piece, headings }) => [
      { title, piece, isInside: false },
      ...headings.map((heading) => ({ ...heading, isInside: true })),
    ])
    .map((entry) => {
      const key = `${entry.piece} ${lettersOf(entry.title)}`;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { ...entry, nth };
    });
}

/** A list of the Chapters with their headings, to go to one of them. */
function GoTo({ contents, onChoose }: { contents: Contents; onChoose: (entry: Entry) => void }) {
  const entries = entriesOf(contents);
  return (
    <select
      aria-label="Go to a heading"
      // It is a way to go, not where the Learner is, so the same one can be chosen again.
      value=""
      onChange={({ target }) => {
        const entry = entries[Number(target.value)];
        if (entry) onChoose(entry);
      }}
      className="h-8 max-w-40 rounded-md border border-input bg-background px-2 text-sm outline-none thumb:h-11 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <option value="" disabled>
        Contents
      </option>
      {entries.map(({ title, piece, isInside }, i) => (
        // Two headings in one piece may have the same title.
        <option key={`${piece} ${i}`} value={i}>
          {isInside && "\u00a0\u00a0\u00a0"}
          {title}
        </option>
      ))}
    </select>
  );
}
