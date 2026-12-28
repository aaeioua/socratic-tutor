"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { hasPages } from "../../convex/kinds";
import { namesOf } from "../../convex/languages";
import { Chapters } from "@/components/chapters";
import { PageReading, PagesWithErrors } from "@/components/page-reading";
import { FileDrop } from "@/components/file-drop";
import { DownloadOrRemove } from "@/components/remove-source";
import { canStart } from "@/components/start-chapter";
import { ScanLanguages } from "@/components/scan-languages";
import { Button } from "@/components/ui/button";
import { WholeBook } from "@/components/whole-book";
import { counted } from "@/lib/counted";
import { messageOf } from "@/lib/message-of";
import { usePanel } from "@/lib/reader";
import { cn } from "@/lib/utils";

const KIND = { pdf: "PDF", markdown: "Markdown", text: "Text", web: "Web page", epub: "EPUB" };

type SourceProps = FunctionReturnType<typeof api.sources.list>[number];

/** A Source's Chapters, how far it has got until then, or why it can't be read. */
export function Source(source: SourceProps) {
  const { openBook } = usePanel();
  const found = useQuery(api.chapters.list, { source: source._id });
  const reading = useQuery(api.pages.reading, { source: source._id });
  const count = found?.chapters.filter(({ kind }) => kind === "chapter").length ?? 0;
  // A first guess stays while they are looked for again.
  const working = source.status !== "ready" || (found?.state === "finding" && count === 0);

  return (
    <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-6 py-10 max-md:px-4 max-md:py-6">
      <div className="mb-4 flex min-h-9 items-center justify-between gap-4">
        <p className="text-muted-foreground">
          {KIND[source.kind]}
          {hasPages(source.kind) && source.pageCount !== undefined && `, ${counted(source.pageCount, "page")}`}
          {count > 0 && `, ${counted(count, "Chapter")}`}
          {source.scan && source.status === "ready" && `. A scan, read in ${namesOf(source.scan.languages)}`}
        </p>
        {/* The file can be opened as soon as it is here, before its text is read. */}
        {source.status !== "failed" && <Button onClick={() => openBook(source._id)}>Read</Button>}
      </div>
      {source.status === "failed" ? (
        <Failed {...source} />
      ) : working ? (
        <Progress {...source} />
      ) : (
        <>
          {reading && <PageReading {...reading} />}
          {found && <Chapters source={source._id} {...found} />}
          {found && canStart(found.state) && count > 0 && <WholeBook source={source._id} />}
          {reading && <PagesWithErrors source={source._id} pages={reading.mayHaveErrors} />}
        </>
      )}
      {source.status !== "failed" && source.scan && <ScanLanguages source={source._id} languages={source.scan.languages} />}
      <DownloadOrRemove _id={source._id} name={source.name} kind={source.kind} />
    </div>
  );
}

/** The two steps before a Chapter can be started. */
function Progress({ kind, status, pageCount, pagesRead = 0, scan }: SourceProps) {
  const isRead = status === "ready";
  return (
    <ol role="status" className="rounded-lg border">
      <li className={cn("p-4", isRead && "text-muted-foreground")}>
        {status === "waiting" && "Waiting for another Source to be read first."}
        {isRead && "The text has been read."}
        {status === "reading" && (
          <>
            {scan ? (
              <>
                <p>This is a scan, so the app is reading the pictures of its pages, in {namesOf(scan.languages)}.</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  A whole book takes minutes. You can open it meanwhile.
                </p>
              </>
            ) : (
              <p>Reading the text…</p>
            )}
            {/* A text takes a few seconds at most. */}
            {hasPages(kind) && (
              <>
                <progress
                  aria-label="Pages read"
                  value={pagesRead}
                  max={pageCount ?? 1}
                  className="mt-3 block h-1.5 w-full accent-primary"
                />
                <p className="mt-2 text-sm text-muted-foreground">
                  {pageCount === undefined
                    ? "Opening the file"
                    : `${pagesRead} of ${counted(pageCount, "page")}`}
                </p>
              </>
            )}
          </>
        )}
      </li>
      <li className={cn("border-t p-4", !isRead && "text-muted-foreground")}>
        {isRead ? "Finding the Chapters…" : "Next: find the Chapters"}
      </li>
    </ol>
  );
}

function Failed({ _id, problem, scan }: SourceProps) {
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
      {scan && <ScanLanguages source={_id} languages={scan.languages} />}
      <h2 className={cn("mb-3 font-semibold", scan && "mt-8")}>Use something else instead</h2>
      <FileDrop onSent={(replacement) => tryAgain({ source: _id, replacement })} />
    </>
  );
}
