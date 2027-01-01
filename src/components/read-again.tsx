"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ScanText } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { AskDialog } from "@/components/ask-dialog";
import { Choice } from "@/components/choice";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { counted } from "@/lib/counted";
import { inFull } from "@/lib/estimate-words";
import { messageOf } from "@/lib/message-of";
import { modelName } from "@/lib/model-name";
import { useOpenProject } from "@/lib/use-open-project";

/** How a page's reading stands that the Learner may ask for, or has. */
export type Again = FunctionReturnType<typeof api.pages.again>;

/** The open Project's models that can read a page again: the one that is set for pages, and the one for tutoring if it is another and reads images. There may be none. */
function useReaders() {
  const project = useOpenProject()?._id;
  const models = useQuery(api.modelSettings.getForProject, project ? { project } : "skip");
  if (!models) return undefined;
  const { reading, tutoring } = { ...models.everyProject, ...models.project };
  const usual = reading ? [{ name: modelName(reading.model), about: "The model that is set for reading pages.", stronger: false }] : [];
  if (!tutoring.readsImages || tutoring.model === reading?.model) return usual;
  const other = { name: modelName(tutoring.model), about: "The model that is set for tutoring.", stronger: true };
  return [...usual, other];
}

/** Has one page read again, by the model that the Learner picks. On a phone, it can be only a sign. */
export function ReadPageAgain(props: { source: Id<"sources">; n: number; printed?: string; isSmall?: boolean }) {
  const { source, n, printed, isSmall = false } = props;
  const readAgain = useMutation(api.pages.readAgain);
  const readers = useReaders();
  const [problem, setProblem] = useState<string>();
  if (readers?.length === 0) return null;
  const label = printed === undefined ? "Read it again" : `Read p. ${printed} again`;

  async function read(stronger: boolean) {
    setProblem(undefined);
    try {
      await readAgain({ source, n, stronger });
    } catch (error) {
      setProblem(messageOf(error, "That didn't work. Try again."));
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {isSmall ? (
            <Button variant="ghost" size="icon" aria-label={label}>
              <ScanText />
            </Button>
          ) : (
            <Button variant="ghost" size="sm" aria-label={label}>
              Read it again
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={printed === undefined ? "end" : "start"} className="max-w-72">
          {readers?.map(({ name, about, stronger }) => (
            <DropdownMenuItem key={name} onSelect={() => void read(stronger)}>
              <span className="block font-medium">With {name}</span>
              <span className="block text-muted-foreground">{about}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {problem && (
        <p role="alert" className="order-last w-full text-sm text-destructive">
          {problem}
        </p>
      )}
    </>
  );
}

/** Has a started Chapter's pages read again, once the Learner has seen how many that is. */
export function ReadChapterAgain(props: { _id: Id<"chapters">; title: string; isOpen: boolean; onClose: () => void; onCloseAutoFocus: () => void }) {
  const { _id: chapter, title, isOpen, onClose, onCloseAutoFocus } = props;
  const asked = useQuery(api.chapters.toReadAgain, isOpen ? { chapter } : "skip");
  const readAgain = useMutation(api.chapters.readAgain);
  const readers = useReaders();
  const [wantsStronger, setWantsStronger] = useState(false);
  const chosen = readers?.find(({ stronger }) => stronger === wantsStronger) ?? readers?.[0];
  const estimate = useQuery(api.estimates.readAgain, isOpen && chosen ? { chapter, stronger: chosen.stronger } : "skip");
  return (
    <AskDialog
      isOpen={isOpen}
      onOpenChange={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title={`Read “${title}” again?`}
      confirm="Read again"
      isReady={asked !== undefined && asked.pages > 0 && chosen !== undefined}
      act={() => readAgain({ chapter, stronger: chosen?.stronger ?? false })}
      options={
        asked?.pages !== 0 && readers && chosen && (
          <div className="mt-4 space-y-2">
            {readers.length > 1 ? (
              <Choice
                name="Which model"
                options={readers.map(({ name }) => [name, name])}
                chosen={chosen.name}
                onChoose={(name) => setWantsStronger(readers.some((one) => one.name === name && one.stronger))}
              />
            ) : (
              <p>With {chosen.name}</p>
            )}
            <p className="text-sm text-muted-foreground">
              {chosen.about} {estimate && inFull(estimate)}
            </p>
          </div>
        )
      }
    >
      {readers?.length === 0 ? <p>No model is set for reading pages. Choose one in Settings, under Models.</p> : asked ? <WhatIsRead {...asked} /> : <p>Counting its pages…</p>}
    </AskDialog>
  );
}

function WhatIsRead({ pages, isMost }: FunctionReturnType<typeof api.chapters.toReadAgain>) {
  if (pages === 0) {
    return <p>None of its pages has maths, tables or figures. You can have any page read again from the book.</p>;
  }
  return (
    <>
      <p>
        This reads {isMost && "up to "}
        {counted(pages, "page")}: those with maths, tables or figures, and any that were read closely before.
      </p>
      <p>Until a page&apos;s new text is ready, the app uses the old text.</p>
    </>
  );
}

/** What became of the Learner's wish to have a page read again, unless its new text is there. */
export function AgainNote({ again }: { again: Again | undefined }) {
  if (again === "waiting") return "This page is waiting to be read again. Until then, its old text stays.";
  if (again === "reading") return "This page is being read again. Until then, its old text stays.";
  if (again === "failed") return "This page was read again, but not well, so its old text stays.";
  return null;
}
