"use client";

/** The marks beside a book's text, one wherever a Concept is introduced. They stand in a strip of their own, so they never cover the text. */
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useLayoutEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sure } from "../../convex/checks";
import { isText } from "../../convex/dom";
import { nextReview } from "../../convex/reviewDates";
import { leavesOf, pieceOf } from "@/components/copy-frame";
import { statusLabel } from "@/components/mastery";
import { useToday } from "@/lib/calendar";
import { findWords } from "@/lib/cited-words";
import { useThumb } from "@/lib/phone";
import { usePanel } from "@/lib/reader";

type Mark = FunctionReturnType<typeof api.marks.list>[number];
/** A mark, and how far down the middle of its line is, in pixels. */
type Placed = { mark: Mark; middle: number };

// In pixels. The strip is as wide as the larger one where a thumb does the pressing: `pl-9 thumb:pl-11`.
const SIZE = 28;
const SIZE_FOR_THUMB = 44;
// The same line, although its letters may differ in height.
const SAME_LINE = 6;

/** The marks beside one page of a PDF as it is drawn, so many pixels to a point. They stand to the left of what holds it. */
export function PageMarks({ source, page, scale }: { source: Id<"sources">; page: number; scale: number }) {
  const marks = useQuery(api.marks.list, { source, first: page, last: page }) ?? [];
  const placed = marks.flatMap((mark) => (mark.line ? [{ mark, middle: (mark.line.y + mark.line.height / 2) * scale }] : []));
  return (
    <div className="absolute top-0 right-full">
      <Column placed={placed} />
    </div>
  );
}

type TextMarksProps = {
  source: Id<"sources">;
  /** The first and the last piece that is shown, or one page's number. */
  first: number;
  last: number;
  /** The text that stands beside them, or its frame. The marks find their lines again when it is another one. */
  beside: object;
  /** What the text is in, if it isn't beside them on the same page. */
  frame?: HTMLIFrameElement;
};

/** The marks beside a text, whose pieces have their numbers in `data-piece`. They go into the element that holds it, at its left edge. */
export function TextMarks({ source, first, last, beside, frame }: TextMarksProps) {
  const marks = useQuery(api.marks.list, { source, first, last });
  const strip = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ marks: Mark[]; beside: object; placed: Placed[] }>();

  useLayoutEffect(() => {
    if (!marks) return;
    const holder = sure(strip.current?.parentElement);
    const find = () => setFound({ marks, beside, placed: placesOf(marks, holder, frame) });
    find();
    // Another width, a picture or a font moves the lines.
    const observer = new ResizeObserver(find);
    observer.observe(holder);
    return () => observer.disconnect();
  }, [marks, beside, frame]);

  return (
    <div ref={strip} className="absolute top-0 left-0">
      {/* Not those of the text before. */}
      {found && found.marks === marks && found.beside === beside && <Column placed={found.placed} />}
    </div>
  );
}

function placesOf(marks: Mark[], holder: HTMLElement, frame?: HTMLIFrameElement): Placed[] {
  const top = (frame?.getBoundingClientRect().top ?? 0) - holder.getBoundingClientRect().top;
  return marks.flatMap((mark) => {
    const piece = pieceOf(frame ? sure(frame.contentDocument) : holder, mark.page);
    const line = piece && mark.shown && firstLineOf(piece, mark.shown);
    return line ? [{ mark, middle: top + line.top + line.height / 2 }] : [];
  });
}

/** Where the first letter of the words is. */
function firstLineOf(piece: HTMLElement, { words, isAtEnd }: NonNullable<Mark["shown"]>) {
  const [first] = findWords(leavesOf(piece), words, isAtEnd);
  if (!first) return undefined;
  if (!isText(first.node)) return first.node.getClientRects()[0];
  const letter = piece.ownerDocument.createRange();
  letter.setStart(first.node, first.from);
  letter.setEnd(first.node, first.from + 1);
  return letter.getClientRects()[0];
}

/** Each beside its line, or right under the mark before it if there is no room. */
function Column({ placed }: { placed: Placed[] }) {
  const size = useThumb() ? SIZE_FOR_THUMB : SIZE;
  const today = useToday();
  const { openConceptFromBook } = usePanel();
  if (placed.length === 0) return null;

  const stacked: (Placed & { top: number })[] = [];
  for (const { mark, middle } of placed.toSorted((a, b) => a.middle - b.middle)) {
    // One that was merged can have two quotes in one line.
    if (stacked.some((one) => one.mark.concept === mark.concept && middle - one.middle < SAME_LINE)) continue;
    const free = (stacked.at(-1)?.top ?? -size) + size;
    stacked.push({ mark, middle, top: Math.max(free, middle - size / 2) });
  }
  return (
    <ul aria-label="Concepts introduced here" className="relative" style={{ width: size }}>
      {stacked.map(({ mark: { concept, name, status, reviewDates, page }, middle, top }) => {
        const isDue = nextReview(reviewDates, today) === "due";
        const label = `${name}: ${statusLabel({ status, isDue })}`;
        return (
          <li key={`${concept} ${page} ${middle}`} className="absolute left-0" style={{ top }}>
            <button
              type="button"
              aria-label={label}
              title={label}
              onClick={() => openConceptFromBook(concept)}
              style={{ width: size, height: size }}
              className="grid place-items-center rounded-full outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Sign status={status} isDue={isDue} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** An empty circle, one half full, or a full one with a tick. Due adds an exclamation mark. */
function Sign({ status, isDue }: Pick<Mark, "status"> & { isDue: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="none" className="size-5 overflow-visible">
      {status === "not_started" && <circle cx="10" cy="10" r="7" strokeWidth="1.75" className="fill-background stroke-muted-foreground" />}
      {status === "learning" && (
        <>
          <circle cx="10" cy="10" r="7" strokeWidth="1.75" className="fill-background stroke-unsure" />
          <path d="M10 3a7 7 0 0 1 0 14z" className="fill-unsure" />
        </>
      )}
      {status === "mastered" && (
        <>
          <circle cx="10" cy="10" r="8" className="fill-passed" />
          <path d="M6.4 10.3l2.5 2.5 4.8-5.2" strokeWidth="1.9" className="stroke-background" />
        </>
      )}
      {isDue && (
        <>
          <circle cx="17" cy="4" r="5" strokeWidth="1.25" className="fill-foreground stroke-background" />
          <path d="M17 1.4v3M17 6.1v.6" strokeWidth="1.5" className="stroke-background" />
        </>
      )}
    </svg>
  );
}
