"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import { usePanel } from "@/lib/reader";

/** At the top of a Thread that was started from a Chapter: the wait for its Concepts, then how many there are. */
export function StartedChapter({ thread }: { thread: Id<"threads"> }) {
  const progress = useQuery(api.concepts.progress, { thread });
  const find = useMutation(api.concepts.find);
  const { openBook, openConcepts } = usePanel();
  if (!progress) return null;

  const { state, problem, chapter, title, source, firstPage, added, matched } = progress;
  // A Chapter always teaches something, so the Learner has deleted it.
  const allDeleted = state === "found" && added + matched === 0;
  return (
    <div role="status" className="mb-6 rounded-lg border p-4">
      {state === "queued" && <p>Waiting for another Chapter&apos;s Concepts to be found first.</p>}
      {state === "finding" && <p>Finding this Chapter&apos;s Concepts… This takes about a minute.</p>}
      {state === "found" && (
        <p>
          {allDeleted
            ? "You have deleted every Concept that this Chapter teaches. You can bring them back at the end of the Concepts tab."
            : summary(added, matched)}
        </p>
      )}
      {(state === "waiting" || state === "not_found") && (
        <>
          <p>
            {/* A long Chapter is read in several requests, and some may have worked. */}
            {added + matched > 0
              ? `${summary(added, matched)} The rest of this Chapter's Concepts haven't been found.`
              : "This Chapter's Concepts haven't been found."}{" "}
            {problem && <ProblemText {...problem} />}
          </p>
          {state === "waiting" && (
            <p className="mt-2 text-sm text-muted-foreground">The app tries again by itself.</p>
          )}
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(state === "waiting" || state === "not_found") && (
          <ActionButton act={() => find({ chapter })} otherwise="That didn't work. Try again.">
            Try again now
          </ActionButton>
        )}
        {state === "found" ? (
          <Button variant="outline" size="sm" onClick={() => openConcepts(allDeleted ? undefined : { id: chapter, title })}>
            {allDeleted ? "All Concepts" : "See them"}
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => openBook(source, firstPage)}>
            Read the Chapter meanwhile
          </Button>
        )}
      </div>
    </div>
  );
}

function summary(added: number, matched: number) {
  if (matched > 0) return `${matched} already on your map, ${added} new.`;
  return added === 1 ? "1 new Concept is on your map." : `${added} new Concepts are on your map.`;
}
