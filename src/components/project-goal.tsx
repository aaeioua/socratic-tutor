"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { GoalBox } from "@/components/goal-box";
import { ProblemText } from "@/components/problem";
import { counted } from "@/lib/counted";
import { useSavedText } from "@/lib/use-saved-text";

type Saved = FunctionReturnType<typeof api.goals.get>;

/** The Project's goal, which is saved while the Learner writes, and what has its Concepts added to the map. */
export function ProjectGoal({ project }: { project: Id<"projects"> }) {
  const saved = useQuery(api.goals.get, { project });
  return saved ? <Goal project={project} {...saved} /> : null;
}

function Goal({ project, goal, draft }: Saved & { project: Id<"projects"> }) {
  const save = useMutation(api.goals.save);
  const addConcepts = useMutation(api.goals.addConcepts);
  const { text, problem, state, change, saveNow } = useSavedText(goal, (goal) => save({ project, goal }));
  const isUnderWay = draft?.state === "queued" || draft?.state === "finding";
  // What there is of the last draft is about the goal that is saved.
  const shown = text === goal ? draft : undefined;

  return (
    <section className="mb-8">
      <label htmlFor="project-goal" className="mb-2 block font-semibold">
        What you want to learn
      </label>
      <GoalBox
        id="project-goal"
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => void saveNow()}
        aria-describedby="project-goal-about"
        aria-invalid={problem !== undefined}
      />
      <p id="project-goal-about" className="mt-2 text-sm text-muted-foreground">
        The tutor knows this in every Thread. Changing it leaves your map as it is. You can have the Concepts added that it needs and your map lacks.
      </p>
      <div className="mt-2 min-h-5 text-sm">
        {problem ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : (
          <p role="status" className="text-muted-foreground">
            {state === "saving" ? "Saving…" : state === "saved" ? "Saved." : "Saved as you write."}
          </p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton
          disabled={text.trim() === "" || (shown !== undefined && isUnderWay)}
          act={async () => {
            if (await saveNow()) await addConcepts({ project });
          }}
          otherwise="That didn't work. Try again."
        >
          Add Concepts for this goal
        </ActionButton>
      </div>
      <div role="status" className="mt-2 text-sm">{shown && <HowFar {...shown} />}</div>
    </section>
  );
}

function HowFar({ state, problem, added, matched }: NonNullable<Saved["draft"]>) {
  if (state === "queued") return <p>Waiting for another map or Chapter to be done first.</p>;
  if (state === "finding") return <p>Looking for the Concepts that this goal needs… This takes about a minute.</p>;
  if (state === "found") {
    if (added === 0) return <p>Your map already has every Concept that this goal needs.</p>;
    return <p>{matched > 0 ? `${matched} already on your map, ${added} new.` : `${counted(added, "new Concept")} on your map.`}</p>;
  }
  return (
    <p>
      No Concepts were added. {problem && <ProblemText {...problem} />} {state === "waiting" && "The app tries again by itself."}
    </p>
  );
}
