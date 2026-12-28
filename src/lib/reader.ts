import { useMutation, useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Citation } from "../../convex/citations";
import { nothingToLose } from "@/lib/unsaved";
import { useOpenProject } from "@/lib/use-open-project";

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
export type Cited = Pick<Citation, "source" | "page" | "words" | "sentence">;

type Panel = {
  /** Shows a Source at one of its pages, or where the Learner left it. */
  openBook: (source: Id<"sources">, page?: number) => void;
  /** Shows the page of a Citation, or on a phone its text, with the lines that it points to. */
  openCitation: (cited: Cited) => void;
  /** Shows the Concepts of one Chapter, or all of them. */
  openConcepts: (chapter?: ChapterShown) => void;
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

/** Whether a Source of the open Project has been removed, or undefined while that isn't known. */
export function useIsRemoved(source: Id<"sources">) {
  const project = useOpenProject();
  const sources = useQuery(api.sources.list, project ? { project: project._id } : "skip");
  return sources && !sources.some(({ _id }) => _id === source);
}

/** How the vision model did with a page. One that it hasn't read yet goes first from now on. There may be no such page any more. */
export function usePageState(source: Id<"sources">, page: number, isThere = true) {
  const state = useQuery(api.pages.state, isThere ? { source, n: page } : "skip");
  const opened = useMutation(api.pages.opened);
  useEffect(() => {
    // Without it, the page is only read later.
    if (state === "waiting") nothingToLose(opened({ source, n: page })).catch(console.error);
  }, [state, opened, source, page]);
  return state;
}
