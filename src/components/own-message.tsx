"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { ContinueOn } from "@/components/continue-on";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";

export type Message = FunctionReturnType<typeof api.messages.list>["page"][number];

/** What the Learner wrote, given as `children`. The last one can be edited, which replaces the reply to it. */
export function SentMessage({ _id, shown, canEdit, children }: Message & { children: ReactNode }) {
  const edit = useMutation(api.messages.edit);
  // What it is being changed to, while the Learner edits it.
  const [draft, setDraft] = useState<string>();

  if (draft === undefined) {
    return (
      <>
        {children}
        {canEdit && (
          <Button variant="ghost" size="sm" className="mt-1 -ml-2 text-muted-foreground" onClick={() => setDraft(shown)}>
            Edit
          </Button>
        )}
      </>
    );
  }
  return (
    <>
      <Draft value={draft} onChange={setDraft} />
      <p className="mt-2 text-sm text-muted-foreground">
        The tutor will reply again, in place of the reply below. An answer written now won&apos;t count, because you have
        seen that reply.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton
          act={async () => {
            await edit({ message: _id, text: draft });
            setDraft(undefined);
          }}
          otherwise="Your message couldn't be changed. Try again."
          disabled={draft.trim() === "" || draft.trim() === shown}
        >
          Replace
        </ActionButton>
        <Button variant="ghost" size="sm" onClick={() => setDraft(undefined)}>
          Cancel
        </Button>
      </div>
    </>
  );
}

/** A message that got no reply. Nothing sends it again but the Learner. */
export function WaitingMessage(props: Message & { busy: boolean; children: ReactNode }) {
  const { _id, shown, problem, busy, children } = props;
  const sendAgain = useMutation(api.messages.sendAgain);
  const [draft, setDraft] = useState<string>();

  return (
    <>
      {draft === undefined ? children : <Draft value={draft} onChange={setDraft} />}
      <p className="mt-2 text-sm text-destructive">
        Not answered. {problem && <ProblemText {...problem} />}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton
          act={() => sendAgain({ message: _id, text: draft ?? shown })}
          otherwise="Your message couldn't be sent. Try again."
          disabled={busy || draft?.trim() === ""}
        >
          Send again
        </ActionButton>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDraft(draft === undefined ? shown : undefined)}
        >
          {draft === undefined ? "Edit" : "Cancel"}
        </Button>
        {problem && (
          <ContinueOn
            job="tutoring"
            problem={problem}
            waiting={{ message: _id, text: draft ?? shown }}
            disabled={busy || draft?.trim() === ""}
          />
        )}
      </div>
    </>
  );
}

function Draft({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <textarea
      autoFocus
      aria-label="Edit your message"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="field-sizing-content max-h-60 min-h-16 w-lg max-w-full resize-none rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    />
  );
}
