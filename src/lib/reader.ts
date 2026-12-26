import { useParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import type { Citation } from "../../convex/citations";

type Place = {
  /** The Source last opened as the book. */
  book?: Id<"sources">;
  /** The page each Source was left at, by its place in the file. */
  pages: Partial<Record<Id<"sources">, number>>;
};

/** Where the Learner is in the Project's books. The browser remembers it. */
export function usePlace() {
  const { id } = useParams<{ id: string }>();
  const key = `place:${id}`;
  const [place, setPlace] = useState(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only this hook writes it.
    () => JSON.parse(localStorage.getItem(key) ?? '{"pages":{}}') as Place,
  );

  useEffect(() => localStorage.setItem(key, JSON.stringify(place)), [key, place]);

  return {
    ...place,
    open: (book: Id<"sources">) => setPlace((place) => ({ ...place, book })),
    turnTo: (source: Id<"sources">, page: number) =>
      setPlace(({ pages }) => ({ book: source, pages: { ...pages, [source]: page } })),
  };
}

/** A Chapter whose own Concepts are shown. */
export type ChapterShown = { id: Id<"chapters">; title: string };

/** A Citation that the Learner has pressed: a new object each time, so that the book goes back to its lines. */
export type Cited = Pick<Citation, "source" | "page" | "words">;

type Panel = {
  /** Shows a Source at one of its pages, or where the Learner left it. */
  openBook: (source: Id<"sources">, page?: number) => void;
  /** Shows the page of a Citation, with the lines that it points to. */
  openCitation: (cited: Cited) => void;
  /** Shows the Concepts of one Chapter. */
  openConcepts: (chapter: ChapterShown) => void;
  /** Shows the details of one Concept. */
  openConcept: (concept: Id<"concepts">) => void;
  /** Puts the book and the Concepts away. */
  closePanel: () => void;
};

const PanelContext = createContext<Panel>({
  openBook: () => undefined,
  openCitation: () => undefined,
  openConcepts: () => undefined,
  openConcept: () => undefined,
  closePanel: () => undefined,
});

/** Lets a page of the Project choose what the right panel shows. */
export const PanelProvider = PanelContext.Provider;
export const usePanel = () => useContext(PanelContext);
