"use client";

import { useAction, useConvex, useMutation } from "convex/react";
import { useEffect, useState } from "react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { exportReplies } from "@/lib/export-replies";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";

/** Asks before it deletes the Thread, and says what goes and what stays. It goes from the page with its Thread. */
export function DeleteThread(props: {
  _id: Id<"threads">;
  title: string;
  onClose: () => void;
  /** The dialog is gone, and something else can have the focus. */
  onCloseAutoFocus: () => void;
}) {
  const { _id: thread, title, onClose, onCloseAutoFocus } = props;
  const convex = useConvex();
  const findFlagged = useAction(api.flags.inThread);
  const remove = useMutation(api.threads.remove);
  const [flagged, setFlagged] = useState<Id<"messages">[]>();
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    nothingToLose(findFlagged({ thread })).then(setFlagged, (error: unknown) => {
      setProblem(messageOf(error, "The app couldn't look up which replies you reported. Close this and try again."));
    });
  }, [findFlagged, thread]);

  async function confirm() {
    setDeleting(true);
    setProblem(undefined);
    try {
      await remove({ thread });
    } catch (error) {
      setProblem(messageOf(error, "The thread couldn't be deleted. Try again."));
      setDeleting(false);
    }
  }

  return (
    <AlertDialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <AlertDialogContent onClose={onClose} onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>Delete &ldquo;{title}&rdquo;?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">
            <p>This deletes its messages, and the replies you reported in it.</p>
            <p>Your results stay: every concept keeps its status and the answers behind it.</p>
            <p>It can&apos;t be undone. Copies stay in older backups for about a month.</p>
          </div>
        </AlertDialogDescription>
        {flagged && flagged.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
            <p className="w-full">
              You reported {flagged.length === 1 ? "1 reply" : `${flagged.length} replies`} in it. Export first what you
              want to keep. The file may quote your book.
            </p>
            <ActionButton
              act={() => exportReplies(convex, thread, flagged)}
              otherwise="The file couldn't be made. Try again."
            >
              Export
            </ActionButton>
          </div>
        )}
        {problem && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {problem}
          </p>
        )}
        <AlertDialogButtons>
          <AlertDialogCancel asChild>
            <Button variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <Button variant="destructive" disabled={!flagged || deleting} onClick={() => void confirm()}>
            Delete thread
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
  );
}
