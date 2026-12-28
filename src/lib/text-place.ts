import { useEffect, useLayoutEffect, useRef } from "react";
import { sure } from "../../convex/checks";
import type { Cited } from "@/lib/reader";

// How long the Learner has to stop scrolling before their place is kept.
const SETTLED_MS = 150;

type TextPlace<Chosen extends { piece: number }> = {
  /** What scrolls, once the text is in it. */
  view?: HTMLElement;
  /** What the pieces are in, if that isn't `view`: a frame as high as its page, with that page. */
  frame?: HTMLIFrameElement;
  /** The piece at the top of the view, and how far through it: 4.5 is halfway through the fourth. */
  place: number;
  /** The last piece that is shown. */
  last: number;
  /** The Citation that opened the text, whose words are marked by now. */
  cited?: Cited;
  /** The heading or other place that the Learner has chosen to go to: a new object each time. */
  chosen?: Chosen;
  headingIn: (piece: HTMLElement, chosen: Chosen) => Element | undefined;
  onMove: (place: number) => void;
};

/** Scrolls a text to a place that comes from elsewhere, and says where the Learner scrolls to. Returns what to call before going to a place that may be the same. */
export function useTextPlace<Chosen extends { piece: number }>({ view, frame, place, last, cited, chosen, headingIn, onMove }: TextPlace<Chosen>) {
  // Where the view was last scrolled to or found. Only a place from elsewhere scrolls it.
  const shown = useRef<number>(undefined);
  const shownCitation = useRef<Cited>(undefined);

  // New functions each time, which mustn't scroll the view again or stop the wait below.
  const latest = useRef({ headingIn, onMove });
  useLayoutEffect(() => void (latest.current = { headingIn, onMove }));

  useLayoutEffect(() => {
    if (!view) return;
    // Each Citation is gone to once. After that, the text is where the Learner takes it.
    const isNew = cited !== undefined && cited !== shownCitation.current;
    if (shown.current === place && !isNew) return;
    const n = Math.min(Math.floor(place), last);
    const piece = piecesIn(view, frame).find(({ dataset }) => dataset.piece === String(n));
    if (!piece) return;
    const topOf = (element: Element) => topIn(view, frame, element) + view.scrollTop;
    // Once the Learner has scrolled away from it, the text opens where they left off.
    const mark = isNew && cited.page === place ? piece.querySelector("mark") : null;
    const heading = chosen?.piece === place ? latest.current.headingIn(piece, chosen) : undefined;
    // With some of the text above the words in view.
    if (mark) view.scrollTo(0, topOf(mark) - view.clientHeight / 3);
    else view.scrollTo(0, topOf(heading ?? piece) + (heading ? 0 : (place - n) * piece.offsetHeight));
    shown.current = place;
    shownCitation.current = cited;
  }, [view, frame, place, last, cited, chosen]);

  useEffect(() => {
    if (!view) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = placeIn(view, frame);
        if (now === undefined || now === shown.current) return;
        shown.current = now;
        latest.current.onMove(now);
      }, SETTLED_MS);
    };
    view.addEventListener("scroll", onScroll);
    return () => {
      clearTimeout(timer);
      view.removeEventListener("scroll", onScroll);
    };
  }, [view, frame]);

  return () => void (shown.current = undefined);
}

function piecesIn(view: HTMLElement, frame?: HTMLIFrameElement) {
  const holder = frame ? sure(frame.contentDocument) : view;
  return [...holder.querySelectorAll<HTMLElement>("[data-piece]")];
}

/** How far below the top of the view an element begins. */
function topIn(view: HTMLElement, frame: HTMLIFrameElement | undefined, element: Element) {
  // Inside a frame, it is told from the frame's own top.
  return element.getBoundingClientRect().top + (frame?.getBoundingClientRect().top ?? 0) - view.getBoundingClientRect().top;
}

/** The piece at the top of the view, and how far through it. */
function placeIn(view: HTMLElement, frame?: HTMLIFrameElement) {
  const pieces = piecesIn(view, frame);
  const piece = pieces.find((one) => topIn(view, frame, one) + one.offsetHeight > 0) ?? pieces.at(-1);
  if (!piece) return undefined;
  // Never quite 1, which would be the next piece.
  const through = Math.max(0, Math.min(-topIn(view, frame, piece) / piece.offsetHeight, 0.999));
  return Number(piece.dataset.piece) + Math.round(through * 1000) / 1000;
}
