"use client";

import { useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { memo, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { lettersOf } from "../../convex/bookContents";
import { sure } from "../../convex/checks";
import { locate } from "../../convex/citations";
import { headingsIn, plainTitle } from "../../convex/headings";
import { MOST_PIECES } from "../../convex/kinds";
import { BookText } from "@/components/book-text";
import { TextMarks } from "@/components/concept-marks";
import { GoTo } from "@/components/go-to";
import type { Contents, Entry } from "@/components/go-to";
import { NotFound } from "@/components/quote";
import { Button } from "@/components/ui/button";
import type { Cited } from "@/lib/reader";
import { useTextPlace } from "@/lib/text-place";

/** What is shown at once: a Chapter, or a stretch of a long one, by its first and last piece. */
type Stretch = { first: number; last: number };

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
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // The heading that the Learner chose.
  const [chosen, setChosen] = useState<Entry>();
  const goThere = useTextPlace({
    view: (pieces && scroller) ?? undefined,
    place,
    last: stretch.last,
    cited,
    chosen,
    headingIn: (piece, entry) => headingIn(piece, pieces?.find(({ n }) => n === entry.piece)?.text ?? "", entry),
    onMove,
  });

  function goTo(piece: number, entry?: Entry) {
    goThere();
    // A new object, so that it is gone to again.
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
        ref={setScroller}
        role="document"
        aria-label="The text"
        // So that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A region that scrolls has to take the focus.
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto bg-background py-6 pr-6 outline-none max-md:py-4 max-md:pr-4"
      >
        <div className="relative pl-9 thumb:pl-11">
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
          {pieces && <TextMarks source={source} {...stretch} beside={pieces} />}
        </div>
      </div>
    </div>
  );
}

// Typesetting takes a while, and scrolling changes nothing in it.
const Piece = memo(BookText);

/** The place of a heading in its piece. It is told by the text, because typeset maths holds its letters more than once. */
function headingIn(piece: HTMLElement, text: string, { title, nth }: Entry) {
  const wanted = lettersOf(title);
  const same = [...headingsIn(text).entries()].filter(([, one]) => lettersOf(plainTitle(one.title)) === wanted);
  const at = same[nth]?.[0];
  // One in a list or a quote isn't among those that the text is split at.
  const all = [...piece.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((one) => !one.closest("li, blockquote"));
  return at === undefined ? undefined : all[at];
}
