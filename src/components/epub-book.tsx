"use client";

import { useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sure } from "../../convex/checks";
import { TextMarks } from "@/components/concept-marks";
import { Frame, headingInCopy, leavesOf, LinkBar, mark, pieceOf, useCopy } from "@/components/copy-frame";
import type { BookPlace } from "@/components/copy-frame";
import { GoTo } from "@/components/go-to";
import type { Contents, Entry } from "@/components/go-to";
import { NotFound } from "@/components/quote";
import { Button } from "@/components/ui/button";
import { findWords } from "@/lib/cited-words";
import type { Cited } from "@/lib/reader";
import { useTextPlace } from "@/lib/text-place";

type EpubBookProps = {
  source: Id<"sources">;
  name: string;
  /** Whether it has been read. Until then, its pages aren't there. */
  isReady: boolean;
  /** The piece at the top of the view, and how far through it. */
  place: number;
  /** The Citation that opened it, whose words are marked. */
  cited?: Cited;
  onMove: (place: number) => void;
};

/** A page of the book, by the first and last piece of text on it. */
type Page = { first: number; last: number };

/** A Source that is an EPUB: its own pages, one at a time, in a frame that runs nothing and loads nothing from outside. */
export function EpubBook({ source, name, isReady, place, cited, onMove }: EpubBookProps) {
  const contents = useQuery(api.textBook.contents, isReady ? { source } : "skip");
  const pages = useQuery(api.textBook.bookPages, isReady ? { source } : "skip");
  if (!contents || !pages || pages.length === 0) {
    return (
      <p role="status" className="p-6 text-muted-foreground">
        {isReady ? "Opening the book…" : "The book shows here once it has been read."}
      </p>
    );
  }
  // The file may have been replaced by a shorter one.
  const inside = Math.max(1, Math.min(place, sure(pages.at(-1)).last + 1));
  return <Reader {...{ source, name, contents, pages, cited, onMove }} place={inside} />;
}

type ReaderProps = Omit<EpubBookProps, "isReady"> & { contents: Contents; pages: Page[] };

/** Where the Learner has chosen to go: an entry of the contents, or where a link leads. */
type Chosen = Entry | BookPlace;

function Reader({ source, name, contents, pages, place, cited, onMove }: ReaderProps) {
  const at = Math.max(0, pages.findLastIndex(({ first }) => first <= place));
  const page = sure(pages[at]);
  const { copy, hasFailed, openAgain } = useCopy(useQuery(api.textBook.bookPageUrl, { source, first: page.first }) ?? undefined);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // The frame, once the page is in it as high as it is.
  const [filled, setFrame] = useState<HTMLIFrameElement>();
  // Not that of the page before, which is gone already.
  const frame = copy && filled;
  // The address of the link to the web that was pressed last.
  const [address, setAddress] = useState<string>();
  const [chosen, setChosen] = useState<Chosen>();
  // Where the Learner was at each link in the book that they followed, the last one last.
  const [cameFrom, setCameFrom] = useState<number[]>([]);
  const citedPiece = cited && copy && pieceOf(copy, cited.page);
  const isMissing = citedPiece ? findWords(leavesOf(citedPiece), cited.words).length === 0 : false;

  // Before the view goes to the words.
  useLayoutEffect(() => {
    const piece = cited && frame?.contentDocument && pieceOf(frame.contentDocument, cited.page);
    return piece ? mark(piece, cited.words) : undefined;
  }, [frame, cited]);

  const goThere = useTextPlace<Chosen>({
    view: (frame && scroller) ?? undefined,
    frame,
    place,
    last: page.last,
    cited,
    chosen,
    headingIn: (piece, to) => ("title" in to ? headingInCopy(piece, to) : (piece.querySelector(`[data-anchor~="${Number(to.anchor)}"]`) ?? undefined)),
    onMove,
  });

  function goTo(to: number, choice?: Chosen) {
    goThere();
    setAddress(undefined);
    // A new object, so that it is gone to again.
    setChosen(choice && { ...choice });
    onMove(to);
  }

  // The same function each time, or the frame would be filled again.
  const follow = useRef<(to: BookPlace) => void>(undefined);
  useLayoutEffect(() => {
    follow.current = (to) => {
      setCameFrom((places) => [...places, place]);
      goTo(to.piece, to);
    };
  });
  const onGo = useCallback((to: BookPlace) => follow.current?.(to), []);

  const [before, after] = [pages[at - 1], pages[at + 1]];
  const back = cameFrom.at(-1);
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-3 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
        {back !== undefined && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to where the link was"
            title="Back to where the link was"
            onClick={() => {
              setCameFrom((places) => places.slice(0, -1));
              goTo(back);
            }}
          >
            <Undo2 />
          </Button>
        )}
        {contents.length > 0 && <GoTo contents={contents} onChoose={(entry) => goTo(entry.piece, entry)} />}
        <Button variant="ghost" size="icon" aria-label="Previous page of the book" disabled={!before} onClick={() => before && goTo(before.first)}>
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next page of the book" disabled={!after} onClick={() => after && goTo(after.first)}>
          <ChevronRight />
        </Button>
      </div>
      {isMissing && (
        <div role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          <NotFound isText />
        </div>
      )}
      <div
        ref={setScroller}
        role="document"
        aria-label="The book's page"
        // So that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A region that scrolls has to take the focus.
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto bg-background outline-none"
      >
        {!frame && !hasFailed && (
          <p role="status" className="p-6 text-muted-foreground">
            Opening the page…
          </p>
        )}
        {hasFailed && (
          <div role="alert" className="space-y-3 p-6">
            <p>The page couldn&apos;t be opened.</p>
            <Button variant="outline" onClick={openAgain}>
              Try again
            </Button>
          </div>
        )}
        {copy && (
          // With the space around the page in its frame, the strip is as wide as beside a text.
          <div className="relative pl-5 thumb:pl-7">
            <Frame key={page.first} title="The book's page" copy={copy} onReady={setFrame} onLink={setAddress} onGo={onGo} />
            {frame && <TextMarks source={source} first={page.first} last={page.last} beside={frame} frame={frame} />}
          </div>
        )}
        {frame && after && (
          <div className="px-6 pb-6 max-md:px-4">
            <Button variant="outline" onClick={() => goTo(after.first)}>
              Next page
            </Button>
          </div>
        )}
      </div>
      {address !== undefined && <LinkBar address={address} onClose={() => setAddress(undefined)} />}
    </div>
  );
}
