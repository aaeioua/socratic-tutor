"use client";

import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { api } from "../../convex/_generated/api";
import { hasPages, kindOf } from "../../convex/kinds";
import { isPdf, UNKNOWN_KIND } from "../../convex/pdf";
import { MAX_BYTES, textIn } from "../../convex/textFile";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { sendFile } from "@/lib/send-file";
import { cn } from "@/lib/utils";

type SentFile = FunctionArgs<typeof api.projects.create>;

/** A place to drop a PDF or a text, or choose one. It sends the file, then hands it to `onSent`. */
export function FileDrop({ onSent }: { onSent: (sent: SentFile) => Promise<unknown> }) {
  const uploadUrl = useMutation(api.sources.uploadUrl);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function take(files: FileList | null) {
    const file = files?.[0];
    if (!file || sending) return;
    if (files.length > 1) return setProblem("Add one file at a time.");
    setSending(true);
    setProblem(undefined);
    try {
      const refusal = await refusalOf(file);
      if (refusal) return setProblem(refusal);
      await onSent({ file: await sendFile(file, await uploadUrl()), fileName: file.name });
    } catch (error) {
      setProblem(messageOf(error, "The file couldn't be sent. Try again."));
    } finally {
      setSending(false);
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer.files);
  }

  return (
    <div>
      <div
        onDragOver={(event) => {
          // Without this the browser opens the file itself.
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "grid justify-items-center gap-3 rounded-lg border-2 border-dashed border-input px-6 py-10 text-center",
          over && "border-primary bg-accent",
        )}
      >
        <p className="font-medium" role="status">
          {sending ? "Sending the file…" : "Drop a file here"}
        </p>
        <p className="text-sm text-muted-foreground">A PDF, or a Markdown or text file</p>
        <Button type="button" disabled={sending} onClick={() => input.current?.click()}>
          Choose a file
        </Button>
        <input
          ref={input}
          type="file"
          accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
          hidden
          onChange={(event) => {
            const { files } = event.target;
            void take(files).finally(() => {
              // So that choosing the same file again counts as a change.
              if (input.current) input.current.value = "";
            });
          }}
        />
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Why the app can't read a file, as far as the page can tell. */
async function refusalOf(file: File) {
  if (hasPages(kindOf(file.name))) return isPdf(await file.slice(0, 1024).bytes()) ? undefined : UNKNOWN_KIND;
  // Of a longer one, this is enough to say so.
  const read = textIn(await file.slice(0, MAX_BYTES + 1).bytes());
  return "problem" in read ? read.problem : undefined;
}
