"use client";

import { useEffect, useRef, useState } from "react";
import { isRecord } from "../../convex/checks";
import {
  AlertDialog,
  AlertDialogButtons,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { inWords } from "@/lib/in-words";
import { loadReplaced } from "@/lib/unsaved";

/** Restores a Backup that is in the folder, once the Learner has read what that does. */
export function RestoreFromFolder({ name, time }: { name: string; time: number }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" aria-label={`Restore the backup of ${inWords(time)}`} onClick={() => setIsOpen(true)}>
        Restore…
      </Button>
      {isOpen && <Ask time={time} address={`/backups/${name}/restore`} onClose={() => setIsOpen(false)} />}
    </>
  );
}

/** A Backup that the app has taken and checked. */
type Sent = { id: string; time: number };

/** Sends a Backup that was downloaded earlier, and restores it after the same question. */
export function RestoreFile() {
  const input = useRef<HTMLInputElement>(null);
  const leaving = useRef<AbortController>(null);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState<Sent>();
  const [problem, setProblem] = useState<string>();

  // Nobody would answer the question any more. The app then removes what it has of the file.
  useEffect(() => () => leaving.current?.abort(), []);

  async function send(file: File) {
    const { signal } = (leaving.current = new AbortController());
    setIsSending(true);
    setProblem(undefined);
    try {
      const answer = await fetch("/backups", { method: "PUT", body: file, signal });
      const refusal = await refusalIn(answer);
      if (refusal !== undefined) return setProblem(refusal);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Written by server/restore.ts.
      const taken = (await answer.json()) as Sent;
      if (signal.aborted) return giveUp(taken);
      signal.addEventListener("abort", () => giveUp(taken));
      setSent(taken);
    } catch {
      setProblem("The file didn't arrive. The connection may have broken off, or the disk of the app may be full. Try again.");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <section aria-labelledby="restore-file" className="mt-8">
      <h2 id="restore-file" className="font-semibold">
        Restore a downloaded backup
      </h2>
      <p className="mt-2">
        This is also how you move to another computer: install the app there, and choose the file that you downloaded here. The app checks the
        file, and asks before it replaces anything.
      </p>
      <Button variant="outline" className="mt-3" disabled={isSending} onClick={() => input.current?.click()}>
        Choose a file…
      </Button>
      <input
        ref={input}
        type="file"
        aria-label="A downloaded backup"
        accept=".zip,application/zip"
        hidden
        onChange={({ target }) => {
          const file = target.files?.[0];
          // So that choosing the same file again counts as a change. The file itself stays.
          if (file) void send(file).finally(() => (target.value = ""));
        }}
      />
      {isSending && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          Sending and checking the file…
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {sent && (
        <Ask
          time={sent.time}
          address={`/backups/uploaded/${sent.id}/restore`}
          onClose={() => {
            leaving.current?.abort();
            setSent(undefined);
          }}
        />
      )}
    </section>
  );
}

/** Also while the page is being left. If it doesn't arrive, the app removes the file after an hour. */
const giveUp = ({ id }: Sent) => void fetch(`/backups/uploaded/${id}`, { method: "DELETE", keepalive: true }).catch(() => undefined);

/** Says what restoring does, and starts it. The app then shows a page of its own until it is done. */
function Ask({ time, address, onClose }: { time: number; address: string; onClose: () => void }) {
  const [isStarting, setIsStarting] = useState(false);
  const starting = useRef<AbortController>(null);
  // Also while the Backup is still being checked. The app then doesn't begin.
  const close = () => {
    starting.current?.abort();
    onClose();
  };
  const [problem, setProblem] = useState<string>();

  async function start() {
    const { signal } = (starting.current = new AbortController());
    setIsStarting(true);
    setProblem(undefined);
    try {
      const refusal = await refusalIn(await fetch(address, { method: "POST", signal }));
      if (refusal === undefined) return loadReplaced();
      setProblem(refusal);
    } catch {
      setProblem("The app didn't answer. Try again.");
    }
    setIsStarting(false);
  }

  return (
    <AlertDialog open onOpenChange={close}>
      <AlertDialogContent onClose={close}>
        <AlertDialogTitle>Restore the backup of {inWords(time)}?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">
            <p>
              This replaces everything in the app, in every project, with what it was then. What is there now is backed up first, into the{" "}
              <code className="font-mono text-sm">backups</code> folder.
            </p>
            <p>The app closes meanwhile, in every open tab, and opens by itself when it is done. That can take a few minutes.</p>
            <p>The OpenRouter key and the Claude sign-in of this app stay as they are.</p>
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
          <Button variant="destructive" disabled={isStarting} onClick={() => void start()}>
            {isStarting ? "Checking the backup…" : "Replace everything"}
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Why the app refused, or undefined if it didn't. */
async function refusalIn(answer: Response) {
  if (answer.ok) return undefined;
  const said: unknown = answer.status === 422 ? await answer.json() : undefined;
  return isRecord(said) && typeof said.message === "string" ? said.message : `The app couldn't do this (${answer.status}). Try again.`;
}
