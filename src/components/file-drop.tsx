"use client";

import { useAction, useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { useId, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import { hasPages, kindOf } from "../../convex/kinds";
import { isArchive, isPdf, NOT_AN_EPUB, UNKNOWN_KIND } from "../../convex/pdf";
import { MAX_BYTES, textIn } from "../../convex/textFile";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { sendFile } from "@/lib/send-file";
import { cn } from "@/lib/utils";

type SentFile = FunctionArgs<typeof api.projects.create>;

/** A place to drop a PDF, an EPUB or a text, or choose one, or to give the address of a web page. It sends the file or has the page saved, then hands it to `onSent`. */
export function FileDrop({ onSent }: { onSent: (sent: SentFile) => Promise<unknown> }) {
  const uploadUrl = useMutation(api.sources.uploadUrl);
  const field = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const save = useAction(api.webPages.save);
  const [address, setAddress] = useState("");
  const [busyWith, setBusyWith] = useState<"file" | "page">();
  const [problem, setProblem] = useState<string>();

  async function take(files: FileList | null) {
    const file = files?.[0];
    if (!file || busyWith) return;
    if (files.length > 1) return setProblem("Add one file at a time.");
    await handIn("file", "The file couldn't be sent. Try again.", async () => {
      const refusal = await refusalOf(file);
      if (refusal) return setProblem(refusal);
      await onSent({ file: await sendFile(file, await uploadUrl()), fileName: file.name });
    });
  }

  async function takePage(event: FormEvent) {
    event.preventDefault();
    const wanted = address.trim();
    if (wanted === "" || busyWith) return;
    // As people write them, without its beginning.
    const full = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(wanted) ? wanted : `https://${wanted}`;
    await handIn("page", "The page couldn't be added. Try again.", async () => {
      await onSent(await save({ address: full }));
    });
  }

  async function handIn(what: "file" | "page", otherwise: string, send: () => Promise<void>) {
    setBusyWith(what);
    setProblem(undefined);
    try {
      await send();
    } catch (error) {
      setProblem(messageOf(error, otherwise));
    } finally {
      setBusyWith(undefined);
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
          {busyWith === "file" ? "Sending the file…" : "Drop a file here"}
        </p>
        <p className="text-sm text-muted-foreground">A PDF, an EPUB, or a Markdown or text file</p>
        <Button type="button" disabled={busyWith !== undefined} onClick={() => input.current?.click()}>
          Choose a file
        </Button>
        <input
          ref={input}
          type="file"
          accept=".pdf,.epub,.md,.markdown,.txt,application/pdf,application/epub+zip,text/markdown,text/plain"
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
      <form onSubmit={(event) => void takePage(event)} className="mt-4">
        <label htmlFor={field} className="text-sm font-medium">
          Or paste the address of a web page
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id={field}
            // Not "url", with which the browser would refuse one without "https://".
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://"
            value={address}
            onChange={({ target }) => setAddress(target.value)}
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none thumb:h-11 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <Button type="submit" variant="outline" disabled={busyWith !== undefined || address.trim() === ""}>
            Add the page
          </Button>
        </div>
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {busyWith === "page" ? "Fetching the page and its pictures…" : "The app saves a copy of the article, without menus and advertising."}
        </p>
      </form>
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
  const kind = kindOf(file.name);
  // The app tells the rest once it has opened it.
  if (kind === "epub") return isArchive(await file.slice(0, 4).bytes()) ? undefined : NOT_AN_EPUB;
  if (hasPages(kind)) return isPdf(await file.slice(0, 1024).bytes()) ? undefined : UNKNOWN_KIND;
  // Of a longer one, this is enough to say so.
  const read = textIn(await file.slice(0, MAX_BYTES + 1).bytes());
  return "problem" in read ? read.problem : undefined;
}
