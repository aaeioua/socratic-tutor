import { useParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";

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

const OpenBookContext = createContext<(source: Id<"sources">) => void>(() => undefined);

/** Lets a page of the Project open a Source in the right panel. */
export const OpenBookProvider = OpenBookContext.Provider;
export const useOpenBook = () => useContext(OpenBookContext);
