"use client";

import { useMutation, useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo } from "react";
import type { CSSProperties } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";
import { startsOnClaude, withCost } from "@/lib/estimate-words";
import { cn } from "@/lib/utils";

type Found = FunctionReturnType<typeof api.chapters.list>;
type Chapter = Found["chapters"][number];

/** Whether the Chapters are settled. A first guess can't be started, because it is about to change. */
export function canStart(state: Found["state"]) {
  return state === "found" || state === "not_found";
}

/** The Chapters that Concepts stand under, once they are settled. */
export function chaptersToList({ state, chapters }: Found) {
  return canStart(state) ? chapters.filter(({ kind }) => kind === "chapter") : [];
}

export function whyNoChapters({ state }: Found) {
  return canStart(state)
    ? "Its chapters haven't been looked for yet. Choose it under Sources."
    : "Its chapters show here once they have been found.";
}

/** Above a Chapter's Concepts: its title and pages, and the way into its Thread. */
export function ChapterHeading({ className, style, ...chapter }: Chapter & { source: Id<"sources">; className?: string; style?: CSSProperties }) {
  return (
    <div className={cn("flex items-center gap-3", className)} style={style}>
      <h3 className="min-w-0 flex-1 font-medium" title={chapter.title}>
        {chapter.title}
      </h3>
      <PageRange {...chapter} />
      <StartChapter {...chapter} />
    </div>
  );
}

/** What starting the Chapters of these Sources uses of the Claude allowance, which isn't on each button, if it uses any. */
export function StartsOnClaude({ sources, className }: { sources: Id<"sources">[]; className?: string }) {
  const ids = sources.join(" ");
  const queries = useMemo(
    () => Object.fromEntries(ids.split(" ").filter(Boolean).map((source) => [source, { query: api.estimates.starts, args: { source } }])),
    [ids],
  );
  const results: Record<string, FunctionReturnType<typeof api.estimates.starts> | Error | undefined> = useQueries(queries);
  const words = startsOnClaude(Object.values(results).flatMap((one) => (one instanceof Error ? [] : (one ?? []))));
  return words ? <p className={cn("text-sm text-muted-foreground", className)}>{words}</p> : null;
}

/** Starts a Chapter in a Thread of its own, or opens the one it was started in. It says what that will roughly cost, once that is known. */
export function StartChapter({ _id, title, thread, source }: Chapter & { source: Id<"sources"> }) {
  const { id: project } = useParams<{ id: string }>();
  const router = useRouter();
  const start = useMutation(api.chapters.start);
  const estimate = useQuery(api.estimates.starts, thread ? "skip" : { source })?.find(({ chapter }) => chapter === _id);
  const address = (thread: string) => `/projects/${project}/threads/${thread}`;

  if (thread) {
    return (
      <Button asChild variant="ghost" size="sm">
        <Link href={address(thread)} aria-label={`Open the thread on ${title}`}>
          Open
        </Link>
      </Button>
    );
  }
  return (
    <ActionButton
      label={withCost(`Start ${title}`, estimate)}
      // With many free requests it takes two lines, so that the title keeps its place.
      className="h-auto min-h-8 max-w-48 sm:max-w-56 py-1 leading-tight whitespace-normal thumb:h-auto thumb:min-h-11"
      act={async () => router.push(address(await start({ chapter: _id })))}
      otherwise="The chapter couldn't be started. Try again."
    >
      {withCost("Start", estimate)}
    </ActionButton>
  );
}

/** Where a Chapter is in a PDF. A text has no pages. */
export function PageRange({ first, last }: Pick<Chapter, "first" | "last">) {
  if (first === undefined) return null;
  return (
    <span className="shrink-0 text-sm text-muted-foreground">
      {first === last ? `p. ${first}` : `pp. ${first}–${last}`}
    </span>
  );
}
