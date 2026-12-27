"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import {
  AlertDialog,
  AlertDialogButtons,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { counted } from "@/lib/counted";
import { messageOf } from "@/lib/message-of";

/** Deletes a Concept, once the Learner has read what goes out of sight with it. */
export function DeleteConcept({ concept, name, onDeleted }: { concept: Id<"concepts">; name: string; onDeleted: () => void }) {
  const record = useQuery(api.learnerModel.get, { concept });
  const remove = useMutation(api.conceptEdits.remove);
  const [isOpen, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const answers = record && [...record.parts, ...record.removed].reduce((sum, { results }) => sum + results.length, 0);

  async function confirm() {
    setDeleting(true);
    setProblem(undefined);
    try {
      await remove({ concept });
      onDeleted();
    } catch (error) {
      setProblem(messageOf(error, "The Concept couldn't be deleted. Try again."));
      setDeleting(false);
    }
  }

  return (
    <AlertDialog open={isOpen} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="mt-8">
          Delete this Concept
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent onClose={() => setOpen(false)}>
        <AlertDialogTitle>Delete &ldquo;{name}&rdquo;?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">
            {answers !== undefined && (
              <p>
                {answers === 0
                  ? "You haven't answered anything on it yet."
                  : `${counted(answers, "answer")} ${answers === 1 ? "goes" : "go"} out of sight with it.`}
              </p>
            )}
            <p>It stays deleted, also if another Chapter teaches it. Concepts that need it will need what it needs.</p>
            <p>You can bring it back with its answers, at the end of the Concepts tab.</p>
          </div>
        </AlertDialogDescription>
        {problem && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {problem}
          </p>
        )}
        <AlertDialogButtons>
          <AlertDialogCancel asChild>
            <Button variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <Button variant="destructive" disabled={answers === undefined || deleting} onClick={() => void confirm()}>
            Delete Concept
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The deleted Concepts, folded away, each with a way back. */
export function DeletedConcepts({ project }: { project: Id<"projects"> }) {
  const deleted = useQuery(api.concepts.deleted, { project });
  const bringBack = useMutation(api.conceptEdits.bringBack);
  if (!deleted || deleted.length === 0) return null;
  return (
    <details className="mb-8 border-t pt-4">
      <summary className="cursor-pointer thumb:py-2.5">{counted(deleted.length, "deleted Concept")}</summary>
      <ul className="mt-2 space-y-2">
        {deleted.map(({ _id: concept, name }) => (
          <li key={concept} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 px-2.5 wrap-anywhere">{name}</p>
            <ActionButton
              act={() => bringBack({ concept })}
              otherwise="It couldn't be brought back. Try again."
              label={`Bring back ${name}`}
            >
              Bring back
            </ActionButton>
          </li>
        ))}
      </ul>
    </details>
  );
}
