"use client";

import { useConvex, useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { openPdf } from "@/lib/open-pdf";
import type { Cited } from "@/lib/reader";
import { cn } from "@/lib/utils";
import { sure } from "../../convex/checks";

type BookProps = {
  source: Id<"sources">;
  name: string;
  /** The page's place in the file. */
  page: number;
  /** The Citation that opened it, whose lines are highlighted on its page. */
  cited?: Cited;
  onTurn: (page: number) => void;
};

/** A Source's original pages, one at a time. */
export function Book({ source, name, page: asked, cited, onTurn }: BookProps) {
  const fileUrl = useQuery(api.sources.fileUrl, { source });
  const { pdf, failed, openAgain } = usePdf(fileUrl);
  // Only this page: the ones around it may be fine.
  const [undrawable, setUndrawable] = useState<number>();
  // The file may have been replaced by a shorter one.
  const page = Math.min(asked, pdf?.numPages ?? asked);
  const mayHaveErrors = usePageState(source, page) === "may_have_errors";

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-3 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous page"
          disabled={!pdf || page <= 1}
          onClick={() => onTurn(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <PageNumber source={source} page={page} onTurn={onTurn} />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next page"
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => onTurn(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
      {mayHaveErrors && (
        <p role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          The app couldn&apos;t read this page well, so what the tutor says about it may have errors.
        </p>
      )}
      {failed || undrawable === page ? (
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
          pdf={pdf}
          page={page}
          cited={cited?.page === page ? cited : undefined}
          onFail={setUndrawable}
        />
      )}
    </div>
  );
}

/** How the vision model did with a page. One that it hasn't read yet goes first from now on. */
function usePageState(source: Id<"sources">, page: number) {
  const state = useQuery(api.pages.state, { source, n: page });
  const opened = useMutation(api.pages.opened);
  useEffect(() => {
    // Without it, the page is only read later.
    if (state === "waiting") opened({ source, n: page }).catch(console.error);
  }, [state, opened, source, page]);
  return state;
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

function PageDrawing(props: {
  pdf?: PDFDocumentProxy;
  page: number;
  cited?: Cited;
  onFail: (page: number) => void;
}) {
  const { pdf, page, cited, onFail } = props;
  const holder = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Its size is in points, as the places of its text are.
  const [drawn, setDrawn] = useState<{ page: number; width: number; height: number }>();
  const isDrawn = drawn?.page === page;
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
        const scale = (width * window.devicePixelRatio) / size.width;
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
    // Always with its scroll bar. Coming and going, it would change the width.
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-scroll p-4 max-md:p-2">
      {drawn === undefined && (
        <p role="status" className="text-muted-foreground">
          Opening the book…
        </p>
      )}
      <div className="relative">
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
