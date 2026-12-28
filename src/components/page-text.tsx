"use client";

import { useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sure } from "../../convex/checks";
import { BookText } from "@/components/book-text";
import { TextMarks } from "@/components/concept-marks";
import { NotFound, TextNote } from "@/components/quote";
import type { Cited } from "@/lib/reader";

/** The best text there is of a page, for a phone, where the page itself is too small to read. */
export function PageText(props: { source: Id<"sources">; page: number; cited?: Cited }) {
  const { source, page: n, cited } = props;
  const page = useQuery(api.pages.text, { source, n, words: cited?.words });
  const scroller = useRef<HTMLDivElement>(null);
  const isHere = page !== undefined;

  // Not again when better text takes this one's place, because the Learner is reading.
  useEffect(() => {
    if (!isHere) return;
    const view = sure(scroller.current);
    const mark = view.querySelector("mark");
    if (!mark) return;
    // With some of the text above it in view.
    const down = mark.getBoundingClientRect().top - view.getBoundingClientRect().top;
    view.scrollTo(0, view.scrollTop + down - view.clientHeight / 3);
  }, [isHere, cited]);

  return (
    <div ref={scroller} role="document" aria-label="The page's text" className="min-h-0 flex-1 overflow-y-auto bg-background py-4 pr-4">
      <div className="relative space-y-4 pl-9 thumb:pl-11">
        {page === undefined && (
          <p role="status" className="text-muted-foreground">
            Opening the page…
          </p>
        )}
        {page === null && <p>This page&apos;s text hasn&apos;t been read yet. You can see the page itself under Original.</p>}
        {page && (
          <>
            <TextNote state={page.state} />
            {cited && !page.cited && <NotFound />}
            {page.text.trim() === "" ? (
              <p>No text was found on this page.</p>
            ) : (
              <div data-piece={n}>
                <BookText text={page.text} words={page.cited?.words} />
              </div>
            )}
            <TextMarks source={source} first={n} last={n} beside={page} />
          </>
        )}
      </div>
    </div>
  );
}
