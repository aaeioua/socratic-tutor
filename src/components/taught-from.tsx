"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";

/** Which of several Sources a Concept is taught from, and the choice of another. With one Source, nothing. */
export function TaughtFrom({ concept }: { concept: Id<"concepts"> }) {
  const sources = useQuery(api.taughtFrom.get, { concept }) ?? [];
  const choose = useMutation(api.taughtFrom.choose);
  if (sources.length === 0) return null;
  const isAlone = sources.filter(({ isUsed }) => isUsed).length === 1;
  const hasChosen = sources.some(({ isChosen }) => isChosen);
  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Taught from</h3>
      <p className="mb-2 text-sm text-muted-foreground">
        {isAlone && hasChosen && "You chose this. The tutor still finds the others when it looks something up."}
        {isAlone && !hasChosen && "Until you choose, this is the book whose chapter you started last."}
        {!isAlone && "More than one book is in use, because this concept has been merged or split. Choose one to have only that."}
      </p>
      <ul className="space-y-2">
        {sources.map(({ _id, name, isUsed, isChosen }) => (
          <li key={_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 wrap-anywhere">
              {name} {isUsed && <span className="text-sm text-muted-foreground">in use</span>}
            </p>
            {!(isChosen && isAlone) && (
              <ActionButton
                label={`${isUsed && isAlone ? "Keep" : "Use"} this book: ${name}`}
                act={() => choose({ concept, source: _id })}
                otherwise="That couldn't be saved. Try again."
              >
                {isUsed && isAlone ? "Keep this book" : "Use this book"}
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
