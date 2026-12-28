"use client";

import { useQuery } from "convex/react";
import { useLayoutEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { PageOrigin } from "../../convex/savedCopy";
import { TextMarks } from "@/components/concept-marks";
import { Frame, headingInCopy, leavesOf, LinkBar, mark, pieceOf, useCopy } from "@/components/copy-frame";
import { GoTo } from "@/components/go-to";
import type { Entry } from "@/components/go-to";
import { NotFound } from "@/components/quote";
import { Button } from "@/components/ui/button";
import { findWords } from "@/lib/cited-words";
import type { Cited } from "@/lib/reader";
import { useTextPlace } from "@/lib/text-place";

type SavedPageProps = {
  source: Id<"sources">;
  name: string;
  origin: PageOrigin;
  /** Whether it has been read, so that its headings and pieces are known. */
  isReady: boolean;
  /** The piece at the top of the view, and how far through it. */
  place: number;
  /** The Citation that opened it, whose words are marked. */
  cited?: Cited;
  onMove: (place: number) => void;
};

/** A Source that is a web page: the copy that was saved of it, in a frame that runs nothing and loads nothing from outside. */
export function SavedPage({ source, name, origin, isReady, place: asked, cited, onMove }: SavedPageProps) {
  const contents = useQuery(api.textBook.contents, isReady ? { source } : "skip");
  const { copy, hasFailed, openAgain } = useCopy(useQuery(api.sources.fileUrl, { source }));
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // The frame, once the copy is in it as high as it is.
  const [frame, setFrame] = useState<HTMLIFrameElement>();
  // The address of the link that was pressed last.
  const [address, setAddress] = useState<string>();
  const [chosen, setChosen] = useState<Entry>();
  const citedPiece = cited && copy && pieceOf(copy, cited.page);
  const isMissing = citedPiece ? findWords(leavesOf(citedPiece), cited.words).length === 0 : false;
  const last = copy?.childElementCount ?? 1;
  // The file may have been replaced by a shorter one.
  const place = Math.max(1, Math.min(asked, last + 1));

  // Before the view goes to the words.
  useLayoutEffect(() => {
    const piece = cited && frame?.contentDocument && pieceOf(frame.contentDocument, cited.page);
    return piece ? mark(piece, cited.words) : undefined;
  }, [frame, cited]);

  const goThere = useTextPlace({
    view: (frame && scroller) ?? undefined,
    frame,
    place,
    last,
    cited,
    chosen,
    headingIn: headingInCopy,
    onMove,
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-1 border-b bg-background px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            Saved on {new Date(origin.savedAt).toLocaleDateString("en-GB", { dateStyle: "medium" })} from{" "}
            <a href={origin.address} target="_blank" rel="noopener noreferrer" title={origin.address} className="underline">
              {origin.address}
            </a>
          </p>
        </div>
        {contents && contents.length > 0 && (
          <GoTo
            contents={contents}
            onChoose={(entry) => {
              goThere();
              // A new object, so that it is gone to again.
              setChosen({ ...entry });
              onMove(entry.piece);
            }}
          />
        )}
      </div>
      {isMissing && (
        <div role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          <NotFound isText />
        </div>
      )}
      <div
        ref={setScroller}
        role="document"
        aria-label="The saved page"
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
            <p>The saved page couldn&apos;t be opened.</p>
            <Button variant="outline" onClick={openAgain}>
              Try again
            </Button>
          </div>
        )}
        {copy && (
          // With the space around the page in its frame, the strip is as wide as beside a text.
          <div className="relative pl-5 thumb:pl-7">
            <Frame title="The saved page" copy={copy} onReady={setFrame} onLink={setAddress} />
            {frame && <TextMarks source={source} first={1} last={last} beside={frame} frame={frame} />}
          </div>
        )}
      </div>
      {address !== undefined && <LinkBar address={address} onClose={() => setAddress(undefined)} />}
    </div>
  );
}
