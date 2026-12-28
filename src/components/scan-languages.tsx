"use client";

import { useMutation, useQuery } from "convex/react";
import { X } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { LANGUAGES, MOST_LANGUAGES, namesOf } from "../../convex/languages";
import { AskDialog } from "@/components/ask-dialog";
import { Button } from "@/components/ui/button";

type Props = { source: Id<"sources">; languages: string[] };

/** Has a scan read again in the languages that the Learner picks, until the app has looked for Concepts in it. */
export function ScanLanguages({ source, languages }: Props) {
  const state = useQuery(api.scans.get, { source });
  const readIn = useMutation(api.scans.readIn);
  const [isOpen, setIsOpen] = useState(false);
  const [chosen, setChosen] = useState(languages);
  if (!state?.canChange) return null;

  const { asked } = state;
  return (
    <section className="mt-8">
      <h2 className="mb-2 font-semibold">Language of the scan</h2>
      {asked && (
        <div role={asked.problem ? "alert" : "status"} className="mb-3 rounded-lg border p-4">
          <p>{asked.problem ?? `Getting ready to read it in ${namesOf(asked.languages)}…`}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {asked.problem ? "Nothing has changed." : "Until then, everything stays as it is."}
          </p>
        </div>
      )}
      <p className="mb-3 text-sm text-muted-foreground">
        If the book isn&apos;t in {namesOf(languages)}, choose its language. You can do that until
        you start a Chapter or have its Concepts found.
      </p>
      <AskDialog
        isOpen={isOpen}
        onOpenChange={(isOpen) => {
          setIsOpen(isOpen);
          if (isOpen) setChosen(asked?.languages ?? languages);
        }}
        trigger={<Button variant="outline">Read it in another language…</Button>}
        title="Which language is the book in?"
        confirm="Read it again"
        isReady={chosen.length > 0}
        act={() => readIn({ source, languages: chosen })}
        options={<Languages chosen={chosen} onChoose={setChosen} />}
      >
        <p>The app reads every page again, which takes minutes for a whole book, and then finds the Chapters again.</p>
        <p>A language other than English is downloaded first, once, from GitHub. Choose several only if the book mixes them.</p>
      </AskDialog>
    </section>
  );
}

const BY_NAME = Object.entries(LANGUAGES);

function Languages({ chosen, onChoose }: { chosen: string[]; onChoose: (languages: string[]) => void }) {
  return (
    <div className="mt-4 space-y-3">
      {chosen.length > 0 && (
        <ul aria-label="Chosen languages" className="flex flex-wrap gap-2">
          {chosen.map((language) => (
            <li key={language} className="flex items-center gap-2 rounded-md border pl-3 text-sm">
              {namesOf([language])}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${namesOf([language])}`}
                onClick={() => onChoose(chosen.filter((one) => one !== language))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {chosen.length < MOST_LANGUAGES && (
        <select
          aria-label="Add a language"
          value=""
          onChange={({ target }) => onChoose([...chosen, target.value])}
          className="h-9 thumb:h-11 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <option value="" disabled>
            Add a language
          </option>
          {BY_NAME.filter(([language]) => !chosen.includes(language)).map(([language, name]) => (
            <option key={language} value={language}>
              {name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
