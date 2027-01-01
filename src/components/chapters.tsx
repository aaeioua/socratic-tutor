"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ChapterAgain, FoundAgain } from "@/components/find-again";
import { ContinueOn } from "@/components/continue-on";
import { ProblemText } from "@/components/problem";
import { canStart, PageRange, StartChapter, StartsOnClaude } from "@/components/start-chapter";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

type Found = FunctionReturnType<typeof api.chapters.list>;

/** The Chapters, and folded away what can't be started. */
export function Chapters({ source, state, problem, chapters }: Found & { source: Id<"sources"> }) {
  const startable = chapters.filter(({ kind }) => kind === "chapter");
  const others = chapters.filter(({ kind }) => kind !== "chapter");

  return (
    <>
      {state === "finding" && startable.length > 0 && (
        <p role="status" className="mb-6 rounded-lg border p-4">
          Finding the chapters… Until then, these are a first guess.
        </p>
      )}
      {/* Once one has been started, they stay as they are. */}
      {(state === "waiting" || state === "not_found") && !chapters.some(({ thread }) => thread) && (
        <NotSorted source={source} state={state} problem={problem} listed={chapters.length > 0} />
      )}
      {startable.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Chapters</h2>
          {canStart(state) && <StartsOnClaude sources={[source]} className="mb-2" />}
          <EntryList source={source} entries={startable} settled={canStart(state)} />
        </section>
      )}
      {others.length > 0 && (
        <details className="mt-6 text-muted-foreground">
          <summary className="cursor-pointer font-medium thumb:py-3">Contents, answers, index and {others[0]?.first === undefined ? "the rest" : "other pages"}</summary>
          <EntryList source={source} entries={others} />
        </details>
      )}
    </>
  );
}

function EntryList({ source, entries, settled }: { source: Id<"sources">; entries: Found["chapters"]; settled?: boolean }) {
  return (
    <ul className="divide-y">
      {entries.map((entry) => (
        <li key={entry._id} className="py-2.5">
          <div className="flex items-center gap-4">
            <span className="min-w-0 flex-1">{entry.title}</span> <PageRange {...entry} />
            {settled && <StartChapter {...entry} source={source} />}
            {settled && <ChapterAgain {...entry} hasPages={entry.first !== undefined} />}
          </div>
          <FoundAgain {...entry} />
        </li>
      ))}
    </ul>
  );
}

/** Why the list isn't final, or that there is none, with a button to look again. */
function NotSorted(props: Pick<Found, "state" | "problem"> & { source: Id<"sources">; listed: boolean }) {
  const { source, state, problem, listed } = props;
  const find = useMutation(api.chapters.find);
  const [refusal, setRefusal] = useState<string>();

  async function look() {
    setRefusal(undefined);
    try {
      await find({ source });
    } catch (error) {
      setRefusal(messageOf(error, "That didn't work. Try again."));
    }
  }

  return (
    <div role="status" className="mb-6 rounded-lg border p-4">
      <p>
        {problem ? <ProblemText {...problem} /> : "This source's chapters haven't been looked for yet."}
      </p>
      {listed && (
        <p className="mt-2 text-sm text-muted-foreground">
          Until a model has sorted them, these chapters are a first guess.
          {state === "waiting" && " The app tries again by itself."}
          {state === "not_found" && " Once you start one, they stay as they are."}
        </p>
      )}
      <Button variant="outline" className="mt-3" onClick={() => void look()}>
        {problem ? "Try again now" : "Find the chapters"}
      </Button>
      {state === "waiting" && problem && (
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          <ContinueOn job="concept_map" problem={problem} />
        </div>
      )}
      {refusal && <p className="mt-2 text-sm text-destructive">{refusal}</p>}
    </div>
  );
}
