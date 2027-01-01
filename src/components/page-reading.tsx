"use client";

import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ContinueOn } from "@/components/continue-on";
import { ProblemText } from "@/components/problem";
import { ReadPageAgain } from "@/components/read-again";
import { Button } from "@/components/ui/button";
import { counted } from "@/lib/counted";
import { usePanel } from "@/lib/reader";

type Reading = FunctionReturnType<typeof api.pages.reading>;

/** How far the vision model has got with the pages of the started Chapters, or why it waits. */
export function PageReading({ progress, problem, waitsForModelOf }: Reading) {
  if (!progress && !problem) return null;
  return (
    <div role="status" className="mb-6 rounded-lg border p-4">
      {problem ? (
        <p>
          {progress?.isAgain
            ? "Some pages haven't been read again yet."
            : "Some pages with maths, tables or figures haven't been read closely."}{" "}
          <ProblemText {...problem} />
        </p>
      ) : (
        <p>{progress?.isAgain ? "Reading pages again…" : "Reading the pages with maths, tables or figures closely…"}</p>
      )}
      {progress && (
        <>
          <progress
            aria-label="Pages read closely"
            value={progress.read}
            max={progress.of}
            className="mt-3 block h-1.5 w-full accent-primary"
          />
          <p className="mt-2 text-sm text-muted-foreground">
            {progress.read} of {counted(progress.of, "page")}
            {problem && ". The app goes on by itself."}
          </p>
        </>
      )}
      {problem && waitsForModelOf && (
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          <ContinueOn job={waitsForModelOf} problem={problem} mustReadImages />
        </div>
      )}
    </div>
  );
}

/** The pages to check against the original. */
export function PagesWithErrors(props: { source: Id<"sources">; pages: Reading["mayHaveErrors"] }) {
  const { openBook } = usePanel();
  if (props.pages.length === 0) return null;
  return (
    <section className="mt-8">
      <h2 className="font-semibold">Pages that may have errors</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The app couldn&apos;t read these well. Check what the tutor says about them in the book.
      </p>
      <ul className="mt-3 divide-y">
        {props.pages.map(({ n, printed, again }) => (
          <li key={n} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <Button variant="outline" size="sm" onClick={() => openBook(props.source, n)}>
              p. {printed}
            </Button>
            {again && (
              <span className="text-sm text-muted-foreground">
                {again === "failed" ? "Read again, but not well." : "Being read again…"}
              </span>
            )}
            {(!again || again === "failed") && <ReadPageAgain source={props.source} n={n} printed={printed} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
