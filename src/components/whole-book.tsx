"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import type { ComponentProps } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { AskDialog } from "@/components/ask-dialog";
import { ContinueOn } from "@/components/continue-on";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import { counted } from "@/lib/counted";
import { inFull, ofCap } from "@/lib/estimate-words";
import { nothingToLose } from "@/lib/unsaved";
import { useLook } from "@/lib/use-look";

type Book = FunctionReturnType<typeof api.wholeBook.get>;
type Progress = NonNullable<Book["pages"]["progress"]>;

/** What the Learner can have done for a whole book at once, or how far that is. A button with nothing left to do isn't there. */
export function WholeBook({ source }: { source: Id<"sources"> }) {
  const book = useQuery(api.wholeBook.get, { source });
  const count = useMutation(api.wholeBook.countPages);
  const readPages = useMutation(api.wholeBook.readPages);
  const findConcepts = useMutation(api.wholeBook.findConcepts);
  const [isAsking, setIsAsking] = useState(false);
  const [hasTried, setHasTried] = useState(false);

  // Until they are counted, nobody knows if any page is left. No model is asked for it.
  const mustCount = book !== undefined && book.pages.left === undefined && book.pages.problem === undefined;
  useEffect(() => {
    // If that can't be asked for, the question shows why.
    if (mustCount) nothingToLose(count({ source })).catch(() => setHasTried(true));
  }, [mustCount, count, source]);
  if (!book) return null;

  const { pages, chapters } = book;
  // While the Learner is told that no page is left, the question stays open.
  const hasPages = pages.progress !== null || (pages.left ?? 0) > 0 || pages.problem !== undefined || hasTried || isAsking;
  const hasChapters = chapters.progress !== null || chapters.left > 0;
  if (!hasPages && !hasChapters) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-3 font-semibold">The whole book</h2>
      <div className="space-y-4">
        {hasChapters &&
          (chapters.progress ? (
            <HowFar source={source} what="chapters" {...chapters.progress} />
          ) : (
            <AskFirst
              label="Find every chapter's concepts…"
              title="Find every chapter's concepts?"
              confirm="Find them"
              isReady
              act={() => findConcepts({ source })}
            >
              <p>
                {counted(chapters.left, "chapter")} {chapters.left === 1 ? "is" : "are"} still to do. Each takes about a minute.
              </p>
              <WhatItTakes source={source} what="chapters" />
              <p>The concepts go on your map. The tutor doesn&apos;t go on to them until you start their chapter.</p>
            </AskFirst>
          ))}
        <FailedChapters failed={chapters.failed} />
        {/* Below the other, because it may come only once the pages are counted, and would move that away from the pointer. */}
        {hasPages &&
          (pages.progress ? (
            <HowFar source={source} what="pages" {...pages.progress} />
          ) : (
            <AskFirst
              label="Read every page closely…"
              title="Read every page closely?"
              confirm="Read them"
              isReady={pages.left !== undefined && pages.left > 0}
              onOpen={async (isOpen) => {
                setIsAsking(isOpen);
                if (isOpen) await nothingToLose(count({ source }));
              }}
              act={() => readPages({ source })}
            >
              <PagesLeft {...pages} source={source} />
            </AskFirst>
          ))}
      </div>
    </section>
  );
}

function PagesLeft({ left, problem, source }: Book["pages"] & { source: Id<"sources"> }) {
  if (left === undefined) return <p>{problem ? <ProblemText {...problem} /> : "Counting its pages…"}</p>;
  if (left === 0) return <p>No page is left that has to be read closely.</p>;
  return (
    <>
      <p>
        {counted(left, "page")} {left === 1 ? "is" : "are"} still to do: scans, and those with maths, tables or figures.
      </p>
      <WhatItTakes source={source} what="pages" />
      <p>Until a page&apos;s new text is ready, the app uses the old text.</p>
    </>
  );
}

/** What a button's work will roughly cost, and what there is for that. */
function WhatItTakes({ source, what }: { source: Id<"sources">; what: "pages" | "chapters" }) {
  const estimate = useQuery(api.estimates.wholeBook, { source })?.[what];
  if (!estimate) return null;
  const { cap, willPause } = estimate;
  const isOnOpenRouter = estimate.costs.some(({ kind }) => kind === "paid" || kind === "free");
  return (
    <>
      <p>{inFull(estimate)}</p>
      {cap && <p>{ofCap(cap, willPause)}</p>}
      {isOnOpenRouter && <LookAtKey />}
    </>
  );
}

/** Has what is left of the key's limit and of today's free requests looked up again. If that fails, what was seen last stays. */
function LookAtKey() {
  useLook(useAction(api.openRouterKey.refresh), "");
  return null;
}

/** A button that does its work only once the Learner has seen how much that is. */
function AskFirst({ label, onOpen, ...asked }: Omit<ComponentProps<typeof AskDialog>, "isOpen" | "onOpenChange" | "trigger"> & {
  label: string;
  onOpen?: (isOpen: boolean) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div>
      <AskDialog
        {...asked}
        isOpen={isOpen}
        onOpenChange={async (isOpen) => {
          setIsOpen(isOpen);
          await onOpen?.(isOpen);
        }}
        trigger={<Button variant="outline">{label}</Button>}
      />
    </div>
  );
}

const WORDS = {
  pages: { doing: "Reading every page closely…", bar: "Pages of the whole book read", thing: "page" },
  chapters: { doing: "Finding every chapter's concepts…", bar: "Chapters of the whole book done", thing: "chapter" },
};

/** In a button's place while it is at work. */
function HowFar(props: Progress & { source: Id<"sources">; what: "pages" | "chapters" }) {
  const { source, what, done, of, canStop, problem, waitsForModelOf, isHeld } = props;
  const stop = useMutation(api.wholeBook.stop);
  const { doing, bar, thing } = WORDS[what];
  return (
    <div className="rounded-lg border p-4">
      <div role="status">
        <p>{canStop ? doing : "Finishing what was begun…"}</p>
        {problem && (
          <p className="mt-2">
            <ProblemText {...problem} /> {!isHeld && "The app goes on by itself."}
          </p>
        )}
        <progress aria-label={bar} value={done} max={of} className="mt-3 block h-1.5 w-full accent-primary" />
        <p className="mt-2 text-sm text-muted-foreground">
          {done} of {counted(of, thing)}
        </p>
      </div>
      {problem && waitsForModelOf && (
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          <ContinueOn job={waitsForModelOf} problem={problem} mustReadImages={what === "pages"} />
        </div>
      )}
      {canStop && (
        <div className="mt-3">
          <ActionButton
            act={() => stop({ source, what })}
            otherwise="That didn't work. Try again."
          >
            Stop, and keep what&apos;s done
          </ActionButton>
        </div>
      )}
    </div>
  );
}

function FailedChapters({ failed }: Pick<Book["chapters"], "failed">) {
  if (failed.length === 0) return null;
  return (
    <div role="status" className="rounded-lg border p-4">
      <p>The concepts of {failed.length === 1 ? "this chapter" : "these chapters"} haven&apos;t been found:</p>
      <ul className="mt-2 space-y-1">
        {failed.map(({ _id, title, problem }) => (
          <li key={_id}>
            <span className="font-medium">{title}</span>: <ProblemText {...problem} />
          </li>
        ))}
      </ul>
    </div>
  );
}
