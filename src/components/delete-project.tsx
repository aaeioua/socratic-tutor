"use client";

import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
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
import { nothingToLose } from "@/lib/unsaved";

type Contents = FunctionReturnType<typeof api.projects.contents>;

/** Deletes the Project, once the Learner has read what goes with it. The layout then opens the list of Projects. */
export function DeleteProject({ _id: project, name }: { _id: Id<"projects">; name: string }) {
  const count = useAction(api.projects.contents);
  const remove = useMutation(api.projects.remove);
  const [isOpen, setIsOpen] = useState(false);
  const [contents, setContents] = useState<Contents>();
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function ask() {
    setContents(undefined);
    setProblem(undefined);
    try {
      setContents(await nothingToLose(count({ project })));
    } catch (error) {
      setProblem(messageOf(error, "The app couldn't look up what is in this project. Close this and try again."));
    }
  }

  async function confirm() {
    setDeleting(true);
    setProblem(undefined);
    try {
      await remove({ project });
    } catch (error) {
      setProblem(messageOf(error, "The project couldn't be deleted. Try again."));
      setDeleting(false);
    }
  }

  return (
    <section className="mt-10 border-t pt-6">
      <h2 className="mb-2 font-semibold">Delete this project</h2>
      <p className="mb-4 text-muted-foreground">You see what goes with it before anything is deleted.</p>
      <AlertDialog
        open={isOpen}
        onOpenChange={(isOpen) => {
          setIsOpen(isOpen);
          if (isOpen) void ask();
        }}
      >
        <AlertDialogTrigger asChild>
          <Button variant="outline" className="text-destructive">
            Delete project…
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent onClose={() => setIsOpen(false)}>
          <AlertDialogTitle>Delete &ldquo;{name}&rdquo;?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="mt-3 space-y-2">{contents ? <WhatGoes {...contents} /> : !problem && <p>Counting what is in it…</p>}</div>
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
            <Button variant="destructive" disabled={!contents || deleting} onClick={() => void confirm()}>
              Delete project
            </Button>
          </AlertDialogButtons>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function WhatGoes({ threads, sources, concepts, results }: Contents) {
  return (
    <>
      <p>
        This deletes {counted(threads, "thread")}, {counted(sources, "source")}, {counted(concepts, "concept")} and{" "}
        {counted(results, "result")}, with the files of its sources and the replies you reported.
      </p>
      <p>It can&apos;t be undone. Copies stay in older backups for about a month.</p>
    </>
  );
}
