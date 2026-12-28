"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { CSSProperties } from "react";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";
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
    ? "Its Chapters haven't been looked for yet. Choose it under Sources."
    : "Its Chapters show here once they have been found.";
}

/** Above a Chapter's Concepts: its title and pages, and the way into its Thread. */
export function ChapterHeading({ className, style, ...chapter }: Chapter & { className?: string; style?: CSSProperties }) {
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

/** Starts a Chapter in a Thread of its own, or opens the one it was started in. */
export function StartChapter({ _id, title, thread }: Chapter) {
  const { id: project } = useParams<{ id: string }>();
  const router = useRouter();
  const start = useMutation(api.chapters.start);
  const address = (thread: string) => `/projects/${project}/threads/${thread}`;

  if (thread) {
    return (
      <Button asChild variant="ghost" size="sm">
        <Link href={address(thread)} aria-label={`Open the Thread on ${title}`}>
          Open
        </Link>
      </Button>
    );
  }
  return (
    <ActionButton
      label={`Start ${title}`}
      act={async () => router.push(address(await start({ chapter: _id })))}
      otherwise="The Chapter couldn't be started. Try again."
    >
      Start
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
