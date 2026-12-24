"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";

type Found = FunctionReturnType<typeof api.chapters.list>;
type Chapter = Found["chapters"][number];

/** Whether the Chapters are settled. A first guess can't be started, because it is about to change. */
export function canStart(state: Found["state"]) {
  return state === "found" || state === "not_found";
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

export function PageRange({ first, last }: Pick<Chapter, "first" | "last">) {
  return (
    <span className="shrink-0 text-sm text-muted-foreground">
      {first === last ? `p. ${first}` : `pp. ${first}–${last}`}
    </span>
  );
}
