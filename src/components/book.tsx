"use client";

import { useConvex, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { PageMarks } from "@/components/concept-marks";
import { PageText } from "@/components/page-text";
import { AgainNote, ReadPageAgain } from "@/components/read-again";
import { Button } from "@/components/ui/button";
import { openPdf } from "@/lib/open-pdf";
import { useNarrow } from "@/lib/phone";
import { usePageState } from "@/lib/reader";
import type { Cited } from "@/lib/reader";
import { cn } from "@/lib/utils";
import { sure } from "../../convex/checks";

type BookProps = {
  source: Id<"sources">;
  name: string;
  /** How many pages it has, once that is known. */
  pageCount?: number;
  /** The page's place in the file. */
  page: number;
  /** The Citation that opened it, whose lines are highlighted on its page. */
  cited?: Cited;
  onTurn: (page: number) => void;
};

/** A Source's original pages, one at a time. On a phone, first their text, which can be read there. */
export function Book({ source, name, pageCount, page: asked, cited, onTurn }: BookProps) {
  const narrow = useNarrow();
  // On a phone, undefined until the Learner first asks for it.
  const [wantsOriginal, setWantsOriginal] = useState<boolean>();
  const isText = narrow && !wantsOriginal;
  const fileUrl = useQuery(api.sources.fileUrl, isText && wantsOriginal === undefined ? "skip" : { source });
  const { pdf, failed, openAgain } = usePdf(fileUrl);
  // Only this page: the ones around it may be fine.
  const [undrawable, setUndrawable] = useState<number>();
  const lastPage = isText ? pageCount : pdf?.numPages;
  // The file may have been replaced by a shorter one.
  const page = Math.min(asked, lastPage ?? asked);
  const { mayHaveErrors, again } = usePageState(source, page);
  const citedHere = cited?.page === page ? cited : undefined;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-3 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
        {narrow && (
          <Button variant="outline" onClick={() => setWantsOriginal(isText)}>
            {isText ? "Original" : "Text"}
          </Button>
        )}
        {(again === "can" || again === "failed") && <ReadPageAgain key={page} source={source} n={page} isSmall={narrow} />}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous page"
          disabled={lastPage === undefined || page <= 1}
          onClick={() => onTurn(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <PageNumber source={source} page={page} onTurn={onTurn} />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next page"
          disabled={lastPage === undefined || page >= lastPage}
          onClick={() => onTurn(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
      {mayHaveErrors && !isText && (
        <p role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          The app couldn&apos;t read this page well, so what the tutor says about it may have errors.
        </p>
      )}
      {again && again !== "can" && (
        <p role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          <AgainNote again={again} />
        </p>
      )}
      {isText ? (
        <PageText key={page} source={source} page={page} cited={citedHere} />
      ) : failed || undrawable === page ? (
        <div role="alert" className="p-6">
          <p>The page couldn&apos;t be shown.</p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => {
              setUndrawable(undefined);
              openAgain();
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <PageDrawing
          source={source}
          pdf={pdf}
          page={page}
          cited={citedHere}
          canEnlarge={narrow}
          onFail={setUndrawable}
        />
      )}
    </div>
  );
}

/** Opens the file, and lets go of it when the book is closed. */
function usePdf(fileUrl: string | undefined) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!fileUrl) return;
    const closing = new AbortController();
    const { signal } = closing;
    const onFail = (error: unknown) => {
      if (signal.aborted) return;
      console.error(error);
      setFailed(true);
    };
    openPdf(fileUrl, { signal, onFail }).then((opened) => signal.aborted || setPdf(opened), onFail);
    return () => {
      closing.abort();
      setPdf(undefined);
    };
  }, [fileUrl, tries]);

  return {
    pdf,
    failed,
    openAgain: () => {
      setFailed(false);
      setTries(tries + 1);
    },
  };
}

// An iPhone shows nothing of a larger drawing.
const MOST_DOTS = 16_000_000;
const MOST_TIMES = 3;

function PageDrawing(props: {
  source: Id<"sources">;
  pdf?: PDFDocumentProxy;
  page: number;
  cited?: Cited;
  /** Whether it can be made larger than the window. */
  canEnlarge: boolean;
  onFail: (page: number) => void;
}) {
  const { source, pdf, page, cited, canEnlarge, onFail } = props;
  const holder = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Its size is in points, as the places of its text are.
  const [drawn, setDrawn] = useState<{ page: number; width: number; height: number }>();
  const isDrawn = drawn?.page === page;
  const [enlarged, setEnlarged] = useState(1);
  const times = canEnlarge ? enlarged : 1;
  // The middle of the view, as a share of what scrolls, while its size changes.
  const middle = useRef<{ x: number; y: number }>(undefined);
  const lines = useQuery(
    api.pages.highlight,
    cited ? { source: cited.source, n: page, words: cited.words } : "skip",
  );

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(sure(entry).contentRect.width));
    observer.observe(sure(holder.current));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || width === 0) return;
    let stale = false;
    let drawing: RenderTask | undefined;
    async function draw(pdf: PDFDocumentProxy) {
      try {
        const original = await pdf.getPage(page);
        if (stale) return;
        const size = original.getViewport({ scale: 1 });
        const scale = Math.min(
          (width * window.devicePixelRatio) / size.width,
          Math.sqrt(MOST_DOTS / (size.width * size.height)),
        );
        const viewport = original.getViewport({ scale });
        // A new one each time, so that the last page stays until this one is ready.
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.className = "block w-full";
        drawing = original.render({ canvas, viewport });
        await drawing.promise;
        if (stale) return;
        sure(holder.current).replaceChildren(canvas);
        setDrawn({ page, width: size.width, height: size.height });
      } catch (error) {
        // Turning the page stops the drawing, which also ends up here.
        if (stale) return;
        console.error(error);
        onFail(page);
      }
    }
    void draw(pdf);
    return () => {
      stale = true;
      drawing?.cancel();
    };
  }, [pdf, page, width, onFail]);

  useEffect(() => {
    // In braces: some browsers return a promise, which React would call as a clean-up.
    sure(scroller.current).scrollTo(0, 0);
  }, [page]);

  function enlarge(to: number) {
    const view = sure(scroller.current);
    middle.current = {
      x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
      y: (view.scrollTop + view.clientHeight / 2) / view.scrollHeight,
    };
    setEnlarged(to);
  }

  useLayoutEffect(() => {
    if (!middle.current) return;
    const { x, y } = middle.current;
    const view = sure(scroller.current);
    view.scrollTo(x * view.scrollWidth - view.clientWidth / 2, y * view.scrollHeight - view.clientHeight / 2);
    middle.current = undefined;
  }, [times]);

  // How far down the page the cited lines begin, once there is a page to scroll.
  const [first] = lines ?? [];
  const citedAt = isDrawn && first ? first.y / drawn.height : undefined;
  useEffect(() => {
    if (!cited || citedAt === undefined) return;
    const view = sure(scroller.current);
    // With some of the text above them in view.
    view.scrollTo(0, citedAt * sure(holder.current).clientHeight - view.clientHeight / 3);
  }, [cited, citedAt]);

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* Always with its scroll bar. Coming and going, it would change the width. */}
      <div ref={scroller} className="min-w-0 flex-1 overflow-y-scroll py-4 pr-4 pl-9 max-md:py-2 max-md:pr-2 thumb:pl-11">
        {drawn === undefined && (
          <p role="status" className="text-muted-foreground">
            Opening the book…
          </p>
        )}
        <div className="relative" style={{ width: `${times * 100}%` }}>
          <div
            ref={holder}
            role="img"
            aria-label="The book's page"
            aria-busy={!isDrawn}
            className={cn(
              "shadow-sm",
              // The page before it, if this one takes a while.
              !isDrawn && "opacity-30 transition-opacity delay-300",
            )}
          />
          {isDrawn && <PageMarks source={source} page={page} scale={width / drawn.width} />}
          {isDrawn && lines && lines.length > 0 && (
            // Blended as one, so that lines that touch don't darken each other.
            <div
              role="img"
              aria-label="The cited lines"
              className="pointer-events-none absolute inset-0 mix-blend-multiply"
            >
              {lines.map(({ x, y, width, height }) => (
                <div
                  key={`${x} ${y}`}
                  className="absolute rounded-xs bg-yellow-200"
                  style={{
                    left: `${(x / drawn.width) * 100}%`,
                    top: `${(y / drawn.height) * 100}%`,
                    width: `${(width / drawn.width) * 100}%`,
                    height: `${(height / drawn.height) * 100}%`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {canEnlarge && (
        <div className="absolute right-4 bottom-4 flex gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Make smaller"
            className="shadow-md"
            disabled={times <= 1}
            onClick={() => enlarge(times - 1)}
          >
            <ZoomOut />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Enlarge"
            className="shadow-md"
            disabled={times >= MOST_TIMES}
            onClick={() => enlarge(times + 1)}
          >
            <ZoomIn />
          </Button>
        </div>
      )}
    </div>
  );
}

/** Shows the page's printed number, and goes to the one that is typed. */
function PageNumber({ source, page, onTurn }: Pick<BookProps, "source" | "page" | "onTurn">) {
  const convex = useConvex();
  const printed = useQuery(api.pages.printedOn, { source, n: page });
  const [typed, setTyped] = useState<string>();
  const [refusal, setRefusal] = useState<string>();
  const isOn = useRef<number>(undefined);
  useEffect(() => {
    isOn.current = page;
    return () => void (isOn.current = undefined);
  }, [page]);
  const [wasOn, setWasOn] = useState(page);
  if (wasOn !== page) {
    // However the page was turned, what was typed or refused is over.
    setWasOn(page);
    setTyped(undefined);
    setRefusal(undefined);
  }
  // Its place in the file, in brackets as on a page without a number of its own.
  const shown = printed === null ? `[${page}]` : (printed ?? "");

  async function go(event: SyntheticEvent) {
    event.preventDefault();
    const wanted = typed?.trim();
    if (!wanted) return;
    setRefusal(undefined);
    if (printed === null) {
      return setRefusal("The page numbers aren't known until the book has been read.");
    }
    const found = await convex.query(api.pages.find, { source, printed: wanted });
    // The answer can take a while, and the Learner may have gone elsewhere.
    if (isOn.current !== page) return;
    if (found === null) setRefusal(`No page is numbered ${wanted}.`);
    else if (found === page) setTyped(undefined);
    else onTurn(found);
  }

  return (
    <>
      <form onSubmit={(event) => void go(event)}>
        <input
          aria-label="Page number"
          value={typed ?? shown}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="h-8 w-16 thumb:h-11 rounded-md border border-input bg-background text-center text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </form>
      {refusal && (
        <p role="alert" className="order-last w-full text-right text-sm text-destructive">
          {refusal}
        </p>
      )}
    </>
  );
}
