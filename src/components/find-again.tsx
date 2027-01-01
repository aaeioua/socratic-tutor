"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Ellipsis } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { AskDialog } from "@/components/ask-dialog";
import { ContinueOn } from "@/components/continue-on";
import { ProblemText } from "@/components/problem";
import { ReadChapterAgain } from "@/components/read-again";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { counted } from "@/lib/counted";
import { inFull } from "@/lib/estimate-words";
import { usePanel } from "@/lib/reader";

type Chapter = FunctionReturnType<typeof api.chapters.list>["chapters"][number];
type Again = NonNullable<Chapter["again"]>;

/** A menu of what can be done again with a Chapter: reading its pages, and finding its Concepts. */
export function ChapterAgain(props: Chapter & { hasPages: boolean }) {
  const { _id, title, conceptsFound, again } = props;
  const canRead = props.isStarted && props.hasPages;
  const [asking, setAsking] = useState<"read" | "find">();
  const menuButton = useRef<HTMLButtonElement>(null);
  if (!canRead && !(conceptsFound && !isUnderWay(again))) return null;

  const dialog = {
    onClose: () => setAsking(undefined),
    // The item of the menu that opened it is gone.
    onCloseAutoFocus: () => menuButton.current?.focus(),
  };
  return (
    <>
      {/* Not modal, because it gives way to a dialog, which is. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={menuButton} variant="ghost" size="icon-xs" aria-label={`More for ${title}`} className="text-muted-foreground">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            // Otherwise the button takes the focus from the dialog.
            if (asking) event.preventDefault();
          }}
        >
          {canRead && <DropdownMenuItem onSelect={() => setAsking("read")}>Read its pages again…</DropdownMenuItem>}
          {conceptsFound && !isUnderWay(again) && (
            <DropdownMenuItem onSelect={() => setAsking("find")}>Find its concepts again…</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ReadChapterAgain _id={_id} title={title} isOpen={asking === "read"} {...dialog} />
      <FindConceptsAgain _id={_id} title={title} isOpen={asking === "find"} {...dialog} />
    </>
  );
}

function isUnderWay(again?: Again) {
  return again !== undefined && again.state !== "found" && again.state !== "not_found";
}

function FindConceptsAgain(props: { _id: Id<"chapters">; title: string; isOpen: boolean; onClose: () => void; onCloseAutoFocus: () => void }) {
  const { _id: chapter, title, isOpen, onClose, onCloseAutoFocus } = props;
  const counts = useQuery(api.findAgain.counts, isOpen ? { chapter } : "skip");
  const estimate = useQuery(api.estimates.findAgain, isOpen ? { chapter } : "skip");
  const start = useMutation(api.findAgain.start);
  return (
    <AskDialog
      isOpen={isOpen}
      onOpenChange={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title={`Find the concepts of “${title}” again?`}
      confirm="Find them again"
      isReady={counts !== undefined}
      act={() => start({ chapter })}
    >
      {counts ? <WhatStays {...counts} /> : <p>Counting its concepts…</p>}
      <p>Until it is done, your map stays as it is. It takes about a minute.</p>
      {estimate && <p>{inFull(estimate)}</p>}
    </AskDialog>
  );
}

function WhatStays({ going, staying }: FunctionReturnType<typeof api.findAgain.counts>) {
  return (
    <>
      <p>
        Everything that you have answered, corrected or edited stays as it is. So do concepts that a thread is on or that another
        chapter teaches.{staying > 0 && ` That is ${staying} of its ${counted(going + staying, "concept")}.`}
      </p>
      <p>
        {going === 0
          ? "None of its concepts can go. New ones may come."
          : `The other${going === 1 ? " one goes if it isn't found again, with its" : ` ${going} go if they aren't found again, with their`} links to other concepts. New ones may come.`}
      </p>
    </>
  );
}

/** Under a Chapter: how far finding its Concepts again has got, and then what it changed, until the Learner puts that away. */
export function FoundAgain({ _id: chapter, title, again }: Pick<Chapter, "_id" | "title" | "again">) {
  const start = useMutation(api.findAgain.start);
  const dismiss = useMutation(api.findAgain.dismiss);
  const { openConcepts } = usePanel();
  if (!again) return null;

  const { state } = again;
  return (
    <div className="mt-2 rounded-lg border p-4 text-sm">
      <div role="status">
        <HowItStands {...again} />
      </div>
      {(state === "waiting" || !isUnderWay(again)) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {state === "found" ? (
            <Button variant="outline" size="sm" onClick={() => openConcepts({ id: chapter, title })}>
              See them
            </Button>
          ) : (
            <ActionButton act={() => start({ chapter })} otherwise="That didn't work. Try again.">
              Try again now
            </ActionButton>
          )}
          {state === "waiting" && again.problem && <ContinueOn job="concept_map" problem={again.problem} />}
          {state !== "waiting" && (
            <ActionButton act={() => dismiss({ chapter })} otherwise="That didn't work. Try again.">
              OK
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}

function HowItStands({ state, problem, outcome }: Again) {
  if (state === "queued") return <p>Its concepts are found again once those of another chapter are done.</p>;
  if (state === "finding") return <p>Finding its concepts again… Until then, your map stays as it is.</p>;
  if (outcome) {
    const { added, stayed, went } = outcome;
    return <p>Its concepts were found again: {added} new, {stayed} stayed and {went} went.</p>;
  }
  return (
    <>
      <p>Its concepts haven&apos;t been found again, so nothing has changed. {problem && <ProblemText {...problem} />}</p>
      {state === "waiting" && <p className="mt-2 text-muted-foreground">The app tries again by itself.</p>}
    </>
  );
}
