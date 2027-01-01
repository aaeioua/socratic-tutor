"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useParams } from "next/navigation";
import { useCallback, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sure } from "../../convex/checks";
import { nextReview } from "../../convex/reviewDates";
import { StatusText } from "@/components/mastery";
import { ChapterHeading, chaptersToList, whyNoChapters } from "@/components/start-chapter";
import { useToday } from "@/lib/calendar";
import { useChaptersOf } from "@/lib/chapters-of";
import { drawMap, GOAL } from "@/lib/concept-map";
import type { Group, Place } from "@/lib/concept-map";
import { cn } from "@/lib/utils";

type Concept = FunctionReturnType<typeof api.concepts.list>[number];
type Source = FunctionReturnType<typeof api.sources.list>[number];
type Found = FunctionReturnType<typeof api.chapters.list>;

// In pixels. Four across fit the panel at its usual width, and a name has room for four lines.
const MOST_COLUMNS = 4;
const LEAST_WIDTH = 128;
const HEIGHT = 102;
const GAP_ACROSS = 16;
const GAP_DOWN = 40;
/** Of what hangs under the selected Concept and those it is linked to. */
const HANGING = 24;
const HEADING = 52;
const SOURCE_NAME = 40;
const NO_CHAPTERS = 56;

/** Where the Learner left a map: how far down it was scrolled, and the selected Concept with its place then. */
type LeftAt = { scrolled: number; selected?: Id<"concepts">; selectedTop?: number };

// Kept apart from the page's parts, for when the Learner comes back from a Concept's details or the book.
const leftAt = new Map<Id<"projects">, LeftAt>();

function keepPlace(project: Id<"projects">, place: Partial<LeftAt>) {
  leftAt.set(project, { scrolled: 0, ...leftAt.get(project), ...place });
}

type MapProps = {
  project: Id<"projects">;
  sources: Source[];
  concepts: Concept[];
  /** Opens a Concept's details. */
  onOpen: (concept: Id<"concepts">) => void;
};

/**
 * The Concepts under their Chapters, with lines from each Prerequisite to what it leads to. To a
 * screen reader it is the list: the lines are hidden from it, and the rest is in the book's order.
 */
export function ConceptMap(props: MapProps) {
  const [width, setWidth] = useState<number>();
  const found = useChaptersOf(props.sources.map(({ _id }) => _id));
  const measure = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(sure(entry).contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={measure} className="mb-8">
      {/* All at once, so that it can be scrolled to where it was. */}
      {width !== undefined && found && <Drawn {...props} width={width} found={found} />}
    </div>
  );
}

function Drawn({ project, sources, concepts, onOpen, width, found }: MapProps & { width: number; found: Found[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(() => leftAt.get(project)?.selected);
  const today = useToday();
  const taught = useTaught(project);

  const columns = Math.max(1, Math.min(MOST_COLUMNS, Math.floor((width + GAP_ACROSS) / (LEAST_WIDTH + GAP_ACROSS))));
  const conceptWidth = (width - (columns - 1) * GAP_ACROSS) / columns;
  const { places, rows, lines } = useMemo(() => drawMap(concepts, { columns, selected }), [concepts, columns, selected]);
  const chosen = concepts.find(({ _id }) => _id === selected);

  const { bottom, tops, drawnSources } = stackUp(sources, found, rows, goalFirst(concepts));
  const across = (column: number) => column * (conceptWidth + GAP_ACROSS);
  const topOf = ({ chapter, row }: Place) => {
    const top = tops.get(chapter);
    return top === undefined ? undefined : top + HEADING + GAP_DOWN + row * (HEIGHT + GAP_DOWN);
  };

  const selectedPlace = selected && places.get(selected);
  const selectedTop = selectedPlace && topOf(selectedPlace);

  const findScroller = () => box.current?.closest("[data-concepts-scroller]");
  const comeBack = useEffectEvent((scroller: Element) => {
    const { scrolled = 0, selectedTop: before } = leftAt.get(project) ?? {};
    // What was changed meanwhile can have moved the selected Concept. It is where it was in the window.
    scroller.scrollTop = scrolled + (selectedTop !== undefined && before !== undefined ? selectedTop - before : 0);
  });
  useLayoutEffect(() => {
    const scroller = findScroller();
    if (!scroller) return;
    comeBack(scroller);
    // Back from the details, whose button had the focus and is gone.
    if (document.activeElement === document.body) {
      box.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
    }
    const keep = () => keepPlace(project, { scrolled: scroller.scrollTop });
    scroller.addEventListener("scroll", keep);
    return () => {
      scroller.removeEventListener("scroll", keep);
      // The details start at their own top.
      scroller.scrollTop = 0;
    };
  }, [project]);
  // After the one above, which needs the place from before.
  useLayoutEffect(() => keepPlace(project, { selectedTop }), [project, selectedTop]);

  function select(concept?: Id<"concepts">) {
    keepPlace(project, { selected: concept });
    setSelected(concept);
  }

  function open(concept: Id<"concepts">) {
    // The browser tells of a scroll only with its next frame, and the map can be gone by then.
    const scroller = findScroller();
    if (scroller) keepPlace(project, { scrolled: scroller.scrollTop });
    onOpen(concept);
  }

  function drawn(concept: Concept) {
    const place = sure(places.get(concept._id));
    return (
      <DrawnConcept
        key={concept._id}
        {...concept}
        isDue={nextReview(concept.reviewDates, today) === "due"}
        isTaught={concept._id === taught}
        link={linkOf(concept._id, chosen)}
        style={{ left: across(place.column), top: topOf(place), width: conceptWidth }}
        onSelect={() => select(concept._id === selected ? undefined : concept._id)}
        onOpen={() => open(concept._id)}
      />
    );
  }

  return (
    <div ref={box} className="relative" style={{ height: bottom }}>
      <Lines
        lines={lines.flatMap(({ from, to, ofSelected }) => {
          const [a, b] = [sure(places.get(from)), sure(places.get(to))];
          const [aTop, bTop] = [topOf(a), topOf(b)];
          if (aTop === undefined || bTop === undefined) return [];
          const start = { x: across(a.column) + conceptWidth / 2, top: aTop };
          const end = { x: across(b.column) + conceptWidth / 2, top: bTop };
          // Beside the lower or upper end, on the side that the line comes from.
          const lane = across(a.column <= b.column ? b.column : b.column + 1) - GAP_ACROSS / 2;
          return [{ key: `${from} ${to}`, ofSelected, path: pathBetween(start, end, lane) }];
        })}
      />
      {tops.has(GOAL) && (
        <section aria-label={draftedHeading(concepts)}>
          <h2 className="absolute inset-x-0 border-t bg-background pt-3 font-semibold" style={{ top: tops.get(GOAL), height: HEADING }}>
            {draftedHeading(concepts)}
          </h2>
          <ul>{concepts.map((concept) => places.get(concept._id)?.chapter === GOAL && drawn(concept))}</ul>
        </section>
      )}
      {drawnSources.map(({ source, nameTop, chapters, whyNone }) => (
        <section key={source._id} aria-label={nameTop !== undefined ? undefined : source.name}>
          {nameTop !== undefined && (
            <h2 className="absolute inset-x-0 truncate bg-background pt-2 font-semibold" style={{ top: nameTop, height: SOURCE_NAME }}>
              {source.name}
            </h2>
          )}
          {whyNone && (
            <p className="absolute inset-x-0 text-sm text-muted-foreground" style={{ top: whyNone.top }}>
              {whyNone.text}
            </p>
          )}
          <ul>
            {chapters.map((chapter) => (
              <li key={chapter._id}>
                {/* Over the lines that pass it. */}
                <ChapterHeading
                  {...chapter}
                  source={source._id}
                  className="absolute inset-x-0 border-t bg-background [&_h3]:line-clamp-2 [&_h3]:leading-tight"
                  style={{ top: tops.get(chapter._id), height: HEADING }}
                />
                <ul>
                  {concepts.map((concept) => places.get(concept._id)?.chapter === chapter._id && drawn(concept))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The heading of the Concepts that were drafted: for the Learner's goal, from their Threads, or both. */
export function draftedHeading(concepts: Concept[]) {
  const drafted = concepts.filter((one) => one.drafted);
  if (drafted.every(({ fromThread }) => fromThread)) return "From your threads";
  return drafted.some(({ fromThread }) => fromThread) ? "For your goal and from your threads" : "For your goal";
}

/** Whether those come before the Concepts of the Project's Sources. Undefined if there are none. */
export function goalFirst(concepts: Concept[]) {
  if (!concepts.some(({ drafted }) => drafted)) return undefined;
  return concepts.find(({ drafted, chapter }) => drafted ?? chapter)?.drafted === true;
}

/** Puts the goal and one Source and Chapter after another down the map, each with the room that its rows need. */
function stackUp(sources: Source[], found: Found[], rows: Map<Group, number>, isGoalFirst?: boolean) {
  let bottom = 0;
  const take = (height: number) => {
    const top = bottom;
    bottom += height;
    return top;
  };
  const tops = new Map<Group, number>();
  const takeRows = (group: Group) => {
    const down = rows.get(group) ?? 0;
    tops.set(group, take(HEADING + (down > 0 ? GAP_DOWN + down * (HEIGHT + GAP_DOWN) : 0)));
  };
  if (isGoalFirst === true) takeRows(GOAL);
  const drawnSources = sources.map((source, i) => {
    const itsOwn = sure(found[i]);
    const nameTop = sources.length > 1 || isGoalFirst !== undefined ? take(SOURCE_NAME) : undefined;
    const chapters = chaptersToList(itsOwn);
    const whyNone = chapters.length === 0 ? { top: take(NO_CHAPTERS), text: whyNoChapters(itsOwn) } : undefined;
    for (const { _id } of chapters) takeRows(_id);
    return { source, nameTop, chapters, whyNone };
  });
  if (isGoalFirst === false) takeRows(GOAL);
  return { bottom, tops, drawnSources };
}

/** The Concept that the open Thread teaches. */
function useTaught(project: Id<"projects">) {
  const { thread: id } = useParams<{ thread?: string }>();
  // The address can name one that isn't there.
  const thread = useQuery(api.threads.list, id ? { project } : "skip")?.find(({ _id }) => _id === id)?._id;
  return useQuery(api.threads.get, thread ? { thread } : "skip")?.concept?._id;
}

type LinkToSelected = "selected" | "needed" | "leads";

function linkOf(id: Id<"concepts">, selected?: Concept): LinkToSelected | undefined {
  if (selected?._id === id) return "selected";
  if (selected?.needs.includes(id)) return "needed";
  if (selected?.leadsTo.includes(id)) return "leads";
  return undefined;
}

function DrawnConcept(
  props: Pick<Concept, "name" | "status"> & {
    isDue: boolean;
    isTaught: boolean;
    link?: LinkToSelected;
    style: { left: number; top?: number; width: number };
    onSelect: () => void;
    onOpen: () => void;
  },
) {
  const { name, status, isDue, isTaught, link, style, onSelect, onOpen } = props;
  const isSelected = link === "selected";
  const hanging = "absolute inset-x-2 top-full rounded-b-md text-center text-xs font-medium";
  return (
    <li className="absolute" style={{ ...style, height: HEIGHT }}>
      <button
        type="button"
        title={name}
        aria-pressed={isSelected}
        onClick={onSelect}
        className={cn(
          "flex size-full flex-col rounded-md border border-input bg-background px-2 py-1.5 text-left outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/50",
          link && "border-primary",
          isSelected && "bg-accent ring-1 ring-primary",
        )}
      >
        {isTaught && <span className="text-xs font-semibold text-primary">Being taught</span>}{" "}
        <span
          className={cn("text-[0.8125rem] leading-tight wrap-break-word hyphens-auto", isTaught ? "line-clamp-3" : "line-clamp-4")}
        >
          {name}
        </span>{" "}
        <span className="mt-auto">
          <StatusText status={status} isDue={isDue} />
        </span>
      </button>
      {isSelected && (
        <button
          type="button"
          aria-label={`Details of ${name}`}
          onClick={onOpen}
          className={cn(hanging, "bg-primary text-primary-foreground hover:bg-primary/90 thumb:after:absolute thumb:after:-inset-2.5")}
          style={{ height: HANGING }}
        >
          Details
        </button>
      )}
      {link && !isSelected && (
        <span className={cn(hanging, "border border-t-0 border-primary bg-background pt-0.5 text-primary")} style={{ height: HANGING }}>
          {link === "needed" ? "Needed first" : "Leads here"}
        </span>
      )}
    </li>
  );
}

function Lines({ lines }: { lines: { key: string; ofSelected: boolean; path: string }[] }) {
  const id = useId();
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
      <defs>
        {[false, true].map((ofSelected) => (
          <marker
            key={String(ofSelected)}
            id={`${id}${ofSelected}`}
            viewBox="0 0 8 8"
            refX="8"
            refY="4"
            markerWidth="8"
            markerHeight="8"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0 0l8 4-8 4z" className={ofSelected ? "fill-primary" : "fill-muted-foreground"} />
          </marker>
        ))}
      </defs>
      {/* Those of the selected Concept over the others. */}
      {lines
        .toSorted((a, b) => Number(a.ofSelected) - Number(b.ofSelected))
        .map(({ key, ofSelected, path }) => (
          <path
            key={key}
            d={path}
            fill="none"
            strokeWidth={ofSelected ? 2 : 1.25}
            className={ofSelected ? "stroke-primary" : "stroke-muted-foreground"}
            markerEnd={`url(#${id}${ofSelected})`}
          />
        ))}
    </svg>
  );
}

type End = { x: number; top: number };

/** From the bottom of one Concept to the top of another. If there are rows between, it goes down between two columns. */
function pathBetween(from: End, to: End, lane: number) {
  // A Concept can need one from a later Chapter. That line goes up, to under what hangs there.
  const isUp = to.top <= from.top;
  const [start, end] = isUp ? [from.top, to.top + HEIGHT + HANGING] : [from.top + HEIGHT, to.top];
  const bend = isUp ? -GAP_DOWN : GAP_DOWN;
  if (!isUp && end - start <= GAP_DOWN) return curve(`M${from.x} ${start}`, from.x, start, to.x, end);
  const [enter, leave] = [start + bend, isUp ? to.top + HEIGHT + GAP_DOWN : end - bend];
  return `${curve(`M${from.x} ${start}`, from.x, start, lane, enter)}V${leave}${curve("", lane, leave, to.x, end)}`;
}

function curve(before: string, x1: number, y1: number, x2: number, y2: number) {
  const middle = (y1 + y2) / 2;
  return `${before}C${x1} ${middle} ${x2} ${middle} ${x2} ${y2}`;
}
