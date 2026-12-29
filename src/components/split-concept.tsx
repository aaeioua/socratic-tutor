"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { ConceptAfter, StepButtons } from "@/components/concept-step";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

type Concept = FunctionReturnType<typeof api.concepts.list>[number];

/** Where the Learner begins to split a Concept. */
export function SplitInTwo({ onBegin }: { onBegin: () => void }) {
  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Split</h3>
      <p className="mb-3 text-sm text-muted-foreground">
        If this concept holds two ideas, move some of its parts to a new one. You see the result before anything changes.
      </p>
      <Button variant="outline" size="sm" onClick={onBegin}>
        Split this concept
      </Button>
    </>
  );
}

/** The step before a split: which Parts move, what the new Concept is called, and what both will be. Nothing changes until it is confirmed. */
export function SplitStep({ concept, onDone }: { concept: Concept; onDone: () => void }) {
  const { _id, name, parts } = concept;
  const split = useMutation(api.conceptEdits.split);
  const heading = useRef<HTMLHeadingElement>(null);
  const nameId = useId();
  const [chosen, setChosen] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [splitting, setSplitting] = useState(false);
  const [problem, setProblem] = useState<string>();
  // Another tab may have removed a Part since.
  const moved = parts.flatMap(({ id }) => (chosen.includes(id) ? [id] : []));
  const isSplit = moved.length > 0 && moved.length < parts.length;
  const now = useQuery(api.splitStep.preview, isSplit ? { concept: _id, moved } : "skip");
  const [last, setLast] = useState(now);
  // The last one stays until that for the new choice is there.
  if (now && now !== last) setLast(now);
  const after = isSplit ? (now ?? last) : undefined;

  // This takes the place of a long screen, whose end was in view.
  useEffect(() => heading.current?.focus(), []);

  async function confirm() {
    setSplitting(true);
    setProblem(undefined);
    try {
      await split({ concept: _id, moved, name: newName });
      onDone();
    } catch (error) {
      setProblem(messageOf(error, "The concept couldn't be split. Try again."));
      setSplitting(false);
    }
  }

  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-20 text-lg font-semibold wrap-anywhere outline-none">
        Split &ldquo;{name}&rdquo; in two?
      </h2>
      <p className="text-sm text-muted-foreground">
        Your answers go with their parts. Both concepts keep the pages, what this one needs and what it leads to, which you can
        change afterwards. Nothing changes until you press Split, and you can undo it after that.
      </p>

      <fieldset className="mt-6">
        <legend className="mb-2 font-semibold">Parts that move to the new concept</legend>
        {parts.map(({ id, text }) => (
          <label key={id} className="flex cursor-pointer items-baseline gap-3 py-1.5 thumb:py-3">
            <input
              type="checkbox"
              checked={chosen.includes(id)}
              onChange={({ target }) => setChosen(target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))}
              className="size-4 shrink-0 translate-y-0.5 accent-primary"
            />
            <span className="min-w-0 wrap-anywhere">{text}</span>
          </label>
        ))}
      </fieldset>

      <label htmlFor={nameId} className="mt-6 mb-2 block font-semibold">
        Name of the new concept
      </label>
      <input
        id={nameId}
        type="text"
        autoComplete="off"
        value={newName}
        onChange={(event) => setNewName(event.target.value)}
        className="w-full rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />

      <h3 className="mt-6 mb-2 font-semibold">After the split</h3>
      {!isSplit && <p className="text-sm text-muted-foreground">Choose at least one part to move, and leave at least one.</p>}
      {after && (
        <div className="space-y-4">
          <div>
            <ConceptAfter name={name} label="Parts that stay" {...after.kept} />
          </div>
          <div>
            <ConceptAfter name={newName.trim() || "The new concept"} label="Parts that move" {...after.moved} />
          </div>
        </div>
      )}

      <StepButtons
        act="Split"
        disabled={splitting || !now || newName.trim() === ""}
        problem={problem}
        onCancel={onDone}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
