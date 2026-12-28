"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ProblemText } from "@/components/problem";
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

type Book = FunctionReturnType<typeof api.wholeBook.get>;
type Progress = NonNullable<Book["pages"]["progress"]>;

/** What the Learner can have done for a whole book at once, or how far that is. A button with nothing left to do isn't there. */
export function WholeBook({ source }: { source: Id<"sources"> }) {
  const book = useQuery(api.wholeBook.get, { source });
  const countPages = useMutation(api.wholeBook.countPages);
  const readPages = useMutation(api.wholeBook.readPages);
  const findConcepts = useMutation(api.wholeBook.findConcepts);
  const [isAsking, setIsAsking] = useState(false);
  const [hasTried, setHasTried] = useState(false);

  // Until they are counted, nobody knows if any page is left. No model is asked for it.
  const mustCount = book !== undefined && book.pages.left === undefined && book.pages.problem === undefined;
  useEffect(() => {
    // If that can't be asked for, the question shows why.
    if (mustCount) countPages({ source }).catch(() => setHasTried(true));
  }, [mustCount, countPages, source]);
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
              label="Find every Chapter's Concepts…"
              title="Find every Chapter's Concepts?"
              confirm="Find them"
              isReady
              act={() => findConcepts({ source })}
            >
              <p>
                {counted(chapters.left, "Chapter")} {chapters.left === 1 ? "is" : "are"} still to do. Each takes about a minute and
                uses your Claude allowance.
              </p>
              <p>The Concepts go on your map. The tutor doesn&apos;t go on to them until you start their Chapter.</p>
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
                if (isOpen) await countPages({ source });
              }}
              act={() => readPages({ source })}
            >
              <PagesLeft {...pages} />
            </AskFirst>
          ))}
      </div>
    </section>
  );
}

function PagesLeft({ left, problem }: Book["pages"]) {
  if (left === undefined) return <p>{problem ? <ProblemText {...problem} /> : "Counting its pages…"}</p>;
  if (left === 0) return <p>No page is left that has to be read closely.</p>;
  return (
    <>
      <p>
        {counted(left, "page")} {left === 1 ? "is" : "are"} still to do: scans, and those with maths, tables or figures. This uses
        your Claude allowance.
      </p>
      <p>Until a page&apos;s new text is there, everything goes on with the old.</p>
    </>
  );
}

/** A button that does its work only once the Learner has seen how much that is. */
function AskFirst(props: {
  label: string;
  title: string;
  confirm: string;
  isReady: boolean;
  onOpen?: (isOpen: boolean) => Promise<void>;
  act: () => Promise<unknown>;
  children: ReactNode;
}) {
  const { label, title, confirm, isReady, onOpen, act, children } = props;
  const [isOpen, setIsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function attempt(what: () => Promise<unknown> | undefined) {
    setProblem(undefined);
    try {
      await what();
      return true;
    } catch (error) {
      setProblem(messageOf(error, "That didn't work. Try again."));
      return false;
    }
  }

  function show(isOpen: boolean) {
    setIsOpen(isOpen);
    void attempt(() => onOpen?.(isOpen));
  }

  async function press() {
    setSending(true);
    if (await attempt(act)) show(false);
    setSending(false);
  }

  return (
    <div>
      <AlertDialog open={isOpen} onOpenChange={show}>
        <AlertDialogTrigger asChild>
          <Button variant="outline">{label}</Button>
        </AlertDialogTrigger>
        <AlertDialogContent onClose={() => show(false)}>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="mt-3 space-y-2">{children}</div>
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
            <Button disabled={!isReady || sending} onClick={() => void press()}>
              {confirm}
            </Button>
          </AlertDialogButtons>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const WORDS = {
  pages: { doing: "Reading every page closely…", bar: "Pages of the whole book read", thing: "page" },
  chapters: { doing: "Finding every Chapter's Concepts…", bar: "Chapters of the whole book done", thing: "Chapter" },
};

/** In a button's place while it is at work. */
function HowFar(props: Progress & { source: Id<"sources">; what: "pages" | "chapters" }) {
  const { source, what, done, of, canStop, problem } = props;
  const stop = useMutation(api.wholeBook.stop);
  const { doing, bar, thing } = WORDS[what];
  return (
    <div className="rounded-lg border p-4">
      <div role="status">
        <p>{canStop ? doing : "Finishing what was begun…"}</p>
        {problem && (
          <p className="mt-2">
            <ProblemText {...problem} /> The app goes on by itself.
          </p>
        )}
        <progress aria-label={bar} value={done} max={of} className="mt-3 block h-1.5 w-full accent-primary" />
        <p className="mt-2 text-sm text-muted-foreground">
          {done} of {counted(of, thing)}
        </p>
      </div>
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
      <p>The Concepts of {failed.length === 1 ? "this Chapter" : "these Chapters"} haven&apos;t been found:</p>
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
