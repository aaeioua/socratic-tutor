"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ScanText } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Choice } from "@/components/choice";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { counted } from "@/lib/counted";
import { messageOf } from "@/lib/message-of";
import { useNarrow } from "@/lib/phone";

/** How a page's reading stands that the Learner may ask for, or has. */
export type Again = FunctionReturnType<typeof api.pages.again>;

const MODELS = {
  Haiku: { about: "The model that usually reads pages.", stronger: false },
  Sonnet: { about: "Stronger, and uses more of your Claude allowance.", stronger: true },
};
const NAMES = ["Haiku", "Sonnet"] as const;

/** Has one page read again, by the model that the Learner picks. On a phone, it can be only a sign. */
export function ReadPageAgain(props: { source: Id<"sources">; n: number; printed?: string; isSmall?: boolean }) {
  const { source, n, printed, isSmall = false } = props;
  const readAgain = useMutation(api.pages.readAgain);
  const [problem, setProblem] = useState<string>();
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
          {NAMES.map((name) => (
            <DropdownMenuItem key={name} onSelect={() => void read(MODELS[name].stronger)}>
              <span className="block font-medium">With {name}</span>
              <span className="block text-muted-foreground">{MODELS[name].about}</span>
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
export function ReadChapterAgain({ _id: chapter, title }: { _id: Id<"chapters">; title: string }) {
  const isSmall = useNarrow();
  const [isOpen, setIsOpen] = useState(false);
  const asked = useQuery(api.chapters.toReadAgain, isOpen ? { chapter } : "skip");
  const readAgain = useMutation(api.chapters.readAgain);
  const [model, setModel] = useState<keyof typeof MODELS>("Haiku");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function confirm() {
    setSending(true);
    setProblem(undefined);
    try {
      await readAgain({ chapter, stronger: MODELS[model].stronger });
      setIsOpen(false);
    } catch (error) {
      setProblem(messageOf(error, "That didn't work. Try again."));
    } finally {
      setSending(false);
    }
  }

  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(isOpen) => {
        setIsOpen(isOpen);
        setProblem(undefined);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size={isSmall ? "icon" : "sm"} aria-label={`Read ${title} again`}>
          {isSmall ? <ScanText /> : "Read again…"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent onClose={() => setIsOpen(false)}>
        <AlertDialogTitle>Read &ldquo;{title}&rdquo; again?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">
            {asked ? <WhatIsRead {...asked} /> : <p>Counting its pages…</p>}
          </div>
        </AlertDialogDescription>
        {asked?.pages !== 0 && (
          <div className="mt-4 space-y-2">
            <Choice name="Which model" options={NAMES.map((name) => [name, name])} chosen={model} onChoose={setModel} />
            <p className="text-sm text-muted-foreground">{MODELS[model].about}</p>
          </div>
        )}
        {problem && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {problem}
          </p>
        )}
        <AlertDialogButtons>
          <AlertDialogCancel asChild>
            <Button variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <Button disabled={!asked || asked.pages === 0 || sending} onClick={() => void confirm()}>
            Read again
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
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
      <p>Until a page&apos;s new text is there, everything goes on with the old.</p>
    </>
  );
}

/** What became of the Learner's wish to have a page read again, unless its new text is there. */
export function AgainNote({ again }: { again: Again | undefined }) {
  if (again === "waiting") return "This page is to be read again. Until then, its old text stays.";
  if (again === "reading") return "This page is being read again. Until then, its old text stays.";
  if (again === "failed") return "This page was read again, but not well, so its old text stays.";
  return null;
}
