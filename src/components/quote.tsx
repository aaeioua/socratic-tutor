"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useLayoutEffect, useRef } from "react";
import { api } from "../../convex/_generated/api";
import { sure } from "../../convex/checks";
import { BookText } from "@/components/book-text";
import { RemovedCitation } from "@/components/removed-citation";
import { Button } from "@/components/ui/button";
import { follow, putBack, reveal, scrollerOf } from "@/lib/pressed";
import type { Pressed } from "@/lib/pressed";
import { useIsRemoved, usePanel, usePageState } from "@/lib/reader";
import type { Cited } from "@/lib/reader";

type PageState = NonNullable<FunctionReturnType<typeof api.pages.text>>["state"];

/** The lines that a Citation points to, inside the Thread, and the way on to their page. */
export function Quote({ cited, pressed }: { cited: Cited; pressed: Pressed }) {
  const { source, page: n, words } = cited;
  const { openCitation } = usePanel();
  const isRemoved = useIsRemoved(source);
  const isThere = isRemoved === false;
  const page = useQuery(api.pages.text, isThere ? { source, n, words } : "skip");
  // Has the page read first, if it still waits.
  usePageState(source, n, isThere);
  const box = useRef<HTMLDivElement>(null);
  const isHere = page !== undefined || isRemoved === true;

  useLayoutEffect(() => {
    if (!isHere) return;
    putBack(pressed);
    reveal(pressed, sure(box.current));
  }, [isHere, pressed]);

  // They change once more when better text takes the place of LiteParse's.
  useEffect(() => {
    const onScroll = () => follow(pressed);
    const observer = new ResizeObserver(() => putBack(pressed));
    observer.observe(sure(box.current));
    const scroller = scrollerOf(pressed);
    scroller?.addEventListener("scroll", onScroll);
    return () => {
      observer.disconnect();
      scroller?.removeEventListener("scroll", onScroll);
    };
  }, [pressed]);

  return (
    <div ref={box} role="group" aria-label="The quoted lines" className="space-y-3 rounded-md border bg-muted p-3">
      {isRemoved ? (
        <RemovedCitation sentence={cited.sentence} />
      ) : page === undefined ? (
        <p role="status" className="text-muted-foreground">
          Opening the lines…
        </p>
      ) : (
        <>
          {page && (
            <p className="text-sm font-medium">
              {page.book}, {page.heading ?? `p. ${page.printed}`}
            </p>
          )}
          {page?.cited ? (
            <>
              <BookText text={page.cited.quote} words={page.cited.words} />
              <TextNote state={page.state} />
            </>
          ) : (
            <NotFound isText={page?.heading !== undefined} />
          )}
          <Button variant="outline" onClick={() => openCitation(cited)}>
            {page?.heading === undefined ? "Read the page" : "Read the text"}
          </Button>
        </>
      )}
    </div>
  );
}

/** Says that a Citation's words aren't where it points. */
export function NotFound({ isText = false }: { isText?: boolean }) {
  return <p>The cited words weren&apos;t found in {isText ? "this text" : "this page's text"}.</p>;
}

/** How far a page's text can be trusted, if it isn't the vision model's. */
export function TextNote({ state }: { state: PageState }) {
  if (state === "read") return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {state === "waiting" &&
        "This page hasn't been read closely yet, so formulas and tables here may be wrong. Better text will take its place."}
      {state === "may_have_errors" &&
        "The app couldn't read this page well, so this text may have errors. Check it in the original."}
      {state === "unread" &&
        "This text comes straight from the PDF, so formulas and tables may be wrong. Check them in the original."}
    </p>
  );
}
