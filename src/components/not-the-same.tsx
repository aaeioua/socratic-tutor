"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import { useCameOf, useUnmatching } from "@/lib/unmatching";

type Concept = FunctionReturnType<typeof api.concepts.list>[number];

/** Undoes a match. It stands beside what it is about, and the wait and why it failed go on a line of their own. */
function NotTheSame({ concept, chapter, about }: { concept: Id<"concepts">; chapter: Id<"chapters">; about: string }) {
  const { state, begin } = useUnmatching(concept, chapter);
  const isWaiting = state === "waiting";
  const problem = state && !isWaiting && "problem" in state ? state.problem : undefined;
  return (
    <>
      <Button variant="outline" size="sm" aria-label={`Not the same: ${about}`} disabled={isWaiting} onClick={() => void begin()}>
        {problem ? "Try again" : "Not the same"}
      </Button>
      {isWaiting && (
        <p role="status" className="basis-full text-sm text-muted-foreground">
          Writing this Chapter&apos;s own version… This takes a few seconds.
        </p>
      )}
      {problem && (
        <p role="alert" className="basis-full text-sm wrap-anywhere">
          Nothing has changed. <ProblemText {...problem} />
        </p>
      )}
    </>
  );
}

/** The same for a Concept in a Chapter's list, if the Chapter was matched to it and didn't come with a merge. */
export function NotTheSameIn({ _id: concept, name, chapter }: Pick<Concept, "_id" | "name"> & { chapter: Id<"chapters"> }) {
  const chapters = useQuery(api.unmatchStep.chapters, { concept });
  const isMatch = chapters?.some(({ _id, isMatch }) => _id === chapter && isMatch);
  return isMatch ? <NotTheSame concept={concept} chapter={chapter} about={name} /> : null;
}

/** The Chapters that teach a Concept. Beside each that was matched to it, the Learner can say that it isn't the same. */
export function TaughtIn({ concept, concepts }: { concept: Id<"concepts">; concepts: Concept[] }) {
  const chapters = useQuery(api.unmatchStep.chapters, { concept }) ?? [];
  const cameOf = useCameOf(concept);
  // An undo takes one off the map again.
  const made = concepts.filter(({ _id }) => cameOf.includes(_id));
  const isOneBook = new Set(chapters.map(({ source }) => source)).size === 1;
  if (chapters.length === 0) return null;
  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Taught in</h3>
      {chapters.some(({ isMatch }) => isMatch) && (
        <p className="mb-2 text-sm text-muted-foreground">
          If a Chapter means something else, press &ldquo;Not the same&rdquo;. Its version becomes a Concept of its own, and your
          answers stay here.
        </p>
      )}
      <ul className="space-y-2">
        {chapters.map(({ _id, title, source, isMatch }) => (
          <li key={_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 wrap-anywhere">
              {title} {!isOneBook && <span className="text-sm text-muted-foreground">in {source}</span>}
            </p>
            {isMatch && <NotTheSame concept={concept} chapter={_id} about={title} />}
          </li>
        ))}
      </ul>
      {made.map(({ _id, name }) => (
        <p key={_id} role="status" className="mt-2 text-sm wrap-anywhere">
          &ldquo;{name}&rdquo; is a Concept of its own now. You can undo that under Edit.
        </p>
      ))}
    </>
  );
}
