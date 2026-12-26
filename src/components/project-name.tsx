"use client";

import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { RenameOutcome } from "@/components/rename-outcome";
import { useRename } from "@/lib/use-rename";

/** The Project's name, which is saved as soon as the Learner leaves the box or presses Enter. */
export function ProjectName({ _id: project, name }: { _id: Id<"projects">; name: string }) {
  const rename = useMutation(api.projects.rename);
  const { draft, setDraft, save, problem, before, undo } = useRename(name, (name) => rename({ project, name }));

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
        <RenameOutcome problem={problem} before={before} undo={undo} />
      </div>
    </>
  );
}
