import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

type Found = FunctionReturnType<typeof api.chapters.list>;

/** The Chapters of several Sources, in their order, once all of them are there. */
export function useChaptersOf(sources: Id<"sources">[]): Found[] | undefined {
  const ids = sources.join(" ");
  const queries = useMemo(
    () => Object.fromEntries(ids.split(" ").filter(Boolean).map((source) => [source, { query: api.chapters.list, args: { source } }])),
    [ids],
  );
  const results: Record<string, Found | Error | undefined> = useQueries(queries);
  const found: Found[] = [];
  for (const source of sources) {
    const one = results[source];
    if (one instanceof Error) throw one;
    if (!one) return undefined;
    found.push(one);
  }
  return found;
}
