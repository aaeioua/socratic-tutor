"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ENDING_OF } from "../../convex/kinds";
import type { SourceKind } from "../../convex/kinds";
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
import { messageOf } from "@/lib/message-of";
import { downloadFrom } from "@/lib/stored-file";

type SourceProps = { _id: Id<"sources">; name: string; kind: SourceKind };

/** What the Learner can do with a Source as a whole, whether or not it could be read: download its file, or remove it. */
export function DownloadOrRemove(source: SourceProps) {
  const fileUrl = useQuery(api.sources.fileUrl, { source: source._id });
  return (
    <section className="mt-10 border-t pt-6">
      <h2 className="mb-2 font-semibold">This source</h2>
      <p className="mb-4 text-muted-foreground">
        You can download {source.kind === "web" ? "the saved copy" : "the original file"}. If you remove this source, you first see what goes with it.
      </p>
      <div className="flex flex-wrap gap-3">
        {fileUrl && (
          <Button variant="outline" asChild>
            {/* A link, so that the browser saves a large file as it comes. */}
            <a href={downloadFrom(fileUrl, `${source.name}${ENDING_OF[source.kind]}`)}>Download</a>
          </Button>
        )}
        <RemoveSource {...source} />
      </div>
    </section>
  );
}

/** Removes the Source, once the Learner has read what goes with it. Its page then opens the Project. */
function RemoveSource({ _id: source, name }: SourceProps) {
  const [isOpen, setIsOpen] = useState(false);
  const concepts = useQuery(api.sources.goesWith, isOpen ? { source } : "skip");
  const remove = useMutation(api.sources.remove);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function confirm() {
    setRemoving(true);
    setProblem(undefined);
    try {
      await remove({ source });
    } catch (error) {
      setProblem(messageOf(error, "The source couldn't be removed. Try again."));
      setRemoving(false);
    }
  }

  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(isOpen) => {
        setIsOpen(isOpen);
        setProblem(undefined);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="text-destructive">
          Remove source…
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent onClose={() => setIsOpen(false)}>
        <AlertDialogTitle>Remove &ldquo;{name}&rdquo;?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">{concepts ? <WhatGoes {...concepts} /> : <p>Counting its concepts…</p>}</div>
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
          <Button variant="destructive" disabled={!concepts || removing} onClick={() => void confirm()}>
            Remove source
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function WhatGoes({ going, staying }: FunctionReturnType<typeof api.sources.goesWith>) {
  return (
    <>
      <p>This removes its text and its file.</p>
      {going + staying > 0 && (
        <p>
          Of its concepts, {going} {going === 1 ? "goes" : "go"} and {staying} {staying === 1 ? "stays" : "stay"}. Those that you
          have answered, corrected or edited stay, and so do those that another source teaches.
        </p>
      )}
      <p>Your threads stay.</p>
      <p>It can&apos;t be undone. Copies stay in older backups for about a month.</p>
    </>
  );
}
