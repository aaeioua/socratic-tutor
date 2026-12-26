"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { messageOf } from "@/lib/message-of";

/** The Project's name, which is saved as soon as the Learner leaves the box or presses Enter. */
export function ProjectName({ _id: project, name }: { _id: Id<"projects">; name: string }) {
  const rename = useMutation(api.projects.rename);
  // What the Learner is changing it to, until that is saved.
  const [draft, setDraft] = useState<string>();
  const [before, setBefore] = useState<string>();
  const [problem, setProblem] = useState<string>();

  async function save() {
    if (draft === undefined) return;
    setProblem(undefined);
    try {
      if (draft.trim() !== name) {
        await rename({ project, name: draft });
        setBefore(name);
      }
      // Unless they have gone on typing.
      setDraft((now) => (now === draft ? undefined : now));
    } catch (error) {
      setProblem(messageOf(error, "The name couldn't be saved. Try again."));
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="project-name" className="mb-2 block font-semibold">
          Name
        </label>
        <input
          id="project-name"
          autoComplete="off"
          value={draft ?? name}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void save()}
          aria-invalid={problem !== undefined}
          className="w-full rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
        />
      </form>
      <div className="mt-2 flex min-h-8 flex-wrap items-center gap-2 text-sm">
        {problem && (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        )}
        {before !== undefined && draft === undefined && (
          <>
            <p role="status" className="min-w-0 wrap-anywhere text-muted-foreground">
              Saved. It was &ldquo;{before}&rdquo;.
            </p>
            <ActionButton
              act={async () => {
                await rename({ project, name: before });
                setBefore(undefined);
              }}
              otherwise="The old name couldn't be saved. Try again."
            >
              Undo
            </ActionButton>
          </>
        )}
      </div>
    </>
  );
}
