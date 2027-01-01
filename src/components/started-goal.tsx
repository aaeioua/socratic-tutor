"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useId, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ContinueOn } from "@/components/continue-on";
import { GoalBox } from "@/components/goal-box";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import { counted } from "@/lib/counted";
import { usePanel } from "@/lib/reader";

/** At the top of a Thread that was started from a goal: the wait for its Concept Map, then how many Concepts there are. */
export function StartedGoal({ thread, project }: { thread: Id<"threads">; project: Id<"projects"> }) {
  const progress = useQuery(api.goals.progress, { thread });
  const sources = useQuery(api.sources.list, { project });
  const tryAgain = useMutation(api.goals.tryAgain);
  const { openConcepts } = usePanel();
  if (!progress) return null;

  const { state, problem, goal, added } = progress;
  return (
    <div className="mb-6 rounded-lg border p-4">
      <div role="status">
        {state === "queued" && <p>Waiting for another map to be done first. You can already ask something.</p>}
        {state === "finding" && <p>Drafting a concept map for your goal… This takes about a minute. You can already ask something.</p>}
        {state === "found" && <p>{counted(added, "concept")} for your goal {added === 1 ? "is" : "are"} on your map.</p>}
        {state === "waiting" && (
          <>
            <p>Your goal is saved, but its concept map hasn&apos;t been drafted. {problem && <ProblemText {...problem} />}</p>
            <p className="mt-2 text-sm text-muted-foreground">The app tries again by itself.</p>
          </>
        )}
        {state === "not_found" && <p>There is no concept map for this goal. {problem && <ProblemText {...problem} />}</p>}
      </div>
      {state === "not_found" ? (
        <AnotherGoal goal={goal} onSend={(goal) => tryAgain({ thread, goal })} />
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          The tutor teaches this from general knowledge. If you add a source, its chapters join this map, and the tutor cites them.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {state === "waiting" && (
          <ActionButton act={() => tryAgain({ thread })} otherwise="That didn't work. Try again.">
            Try again now
          </ActionButton>
        )}
        {state === "waiting" && problem && <ContinueOn job="concept_map" problem={problem} />}
        {state === "found" && (
          <Button variant="outline" size="sm" onClick={() => openConcepts()}>
            See them
          </Button>
        )}
        {sources?.length === 0 && <AddSource project={project} />}
      </div>
    </div>
  );
}

/** Leads to the page where a Source is added. */
export function AddSource({ project }: { project: Id<"projects"> }) {
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={`/projects/${project}/sources/new`}>Add a source</Link>
    </Button>
  );
}

/** Asks for another goal, or the same in other words. */
function AnotherGoal({ goal, onSend }: { goal: string; onSend: (goal: string) => Promise<unknown> }) {
  const id = useId();
  const [text, setText] = useState(goal);
  return (
    <div className="mt-3">
      <label htmlFor={id} className="mb-2 block font-semibold">
        What do you want to learn?
      </label>
      <GoalBox id={id} value={text} onChange={(event) => setText(event.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton disabled={text.trim() === ""} act={() => onSend(text)} otherwise="That didn't work. Try again.">
          Draft a map for this
        </ActionButton>
      </div>
    </div>
  );
}
