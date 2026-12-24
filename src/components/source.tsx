"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { PdfDrop } from "@/components/pdf-drop";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { useOpenBook } from "@/lib/reader";

type SourceProps = FunctionReturnType<typeof api.sources.list>[number];

/** How far a Source has got, or why it can't be read. */
export function Source(source: SourceProps) {
  const openBook = useOpenBook();

  return (
    <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-6 py-10">
      <div className="mb-4 flex min-h-9 items-center justify-between gap-4">
        <p className="text-muted-foreground">
          PDF{source.pageCount !== undefined && `, ${pages(source.pageCount)}`}
        </p>
        {/* The file can be opened as soon as it is here, before its text is read. */}
        {source.status !== "failed" && <Button onClick={() => openBook(source._id)}>Read</Button>}
      </div>
      {source.status === "failed" ? <Failed {...source} /> : <Progress {...source} />}
    </div>
  );
}

function Progress({ status, pageCount, pagesRead = 0 }: SourceProps) {
  return (
    <div role="status" className="rounded-lg border p-4">
      {status === "waiting" && "Waiting for another Source to be read first."}
      {status === "ready" && "The text has been read."}
      {status === "reading" && (
        <>
          <p>Reading the text…</p>
          <progress
            aria-label="Pages read"
            value={pagesRead}
            max={pageCount ?? 1}
            className="mt-3 block h-1.5 w-full accent-primary"
          />
          <p className="mt-2 text-sm text-muted-foreground">
            {pageCount === undefined ? "Opening the file" : `${pagesRead} of ${pages(pageCount)}`}
          </p>
        </>
      )}
    </div>
  );
}

function Failed({ _id, problem }: SourceProps) {
  const tryAgain = useMutation(api.sources.tryAgain);
  const [refusal, setRefusal] = useState<string>();

  async function again() {
    setRefusal(undefined);
    try {
      await tryAgain({ source: _id });
    } catch (error) {
      setRefusal(messageOf(error, "That didn't work. Try again."));
    }
  }

  return (
    <>
      <div role="alert" className="mb-6 rounded-lg border border-destructive p-4">
        <p>{problem}</p>
        <Button variant="outline" className="mt-3" onClick={() => void again()}>
          Try again
        </Button>
        {refusal && <p className="mt-2 text-sm text-destructive">{refusal}</p>}
      </div>
      <h2 className="mb-3 font-semibold">Use another file instead</h2>
      <PdfDrop onSent={(replacement) => tryAgain({ source: _id, replacement })} />
    </>
  );
}

function pages(count: number) {
  return count === 1 ? "1 page" : `${count} pages`;
}
