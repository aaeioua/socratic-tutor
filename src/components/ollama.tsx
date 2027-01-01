"use client";

import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

const USUAL = "host.docker.internal:11434";

/** Where the Learner's own Ollama is, and how much context its models get. `isUsed` says if it does any job, and `hasNone` that no model in it can. */
export function Ollama({ address, context, isUsed, hasNone }: FunctionReturnType<typeof api.ollamaAddress.get> & { isUsed: boolean; hasNone: boolean }) {
  const id = useId();
  const [changing, setChanging] = useState(false);
  const save = useAction(api.ollamaAddress.save);
  const remove = useMutation(api.ollamaAddress.remove);
  const setContext = useMutation(api.ollamaAddress.setContext);
  return (
    <section aria-labelledby={id} className="mt-8 border-t pt-8 text-sm">
      <h2 id={id} className="text-base font-semibold">
        Ollama
      </h2>
      <p className="mt-1 text-muted-foreground">
        Models in your own Ollama can do these jobs too. They cost nothing, and what they are sent goes nowhere but to the computer that Ollama
        runs on. Without a graphics card, a reply can take many minutes.
      </p>
      {address && !changing ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p>
              Ollama is at <span className="font-mono">{address}</span>.
            </p>
            <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
              Change address
            </Button>
            <ActionButton act={() => remove({})} otherwise="That couldn't be changed. Try again.">
              Remove address
            </ActionButton>
          </div>
          {hasNone ? (
            <p role="status" className="mt-3">
              No model that can do a job is installed there. Get one with “ollama pull” and its name, then reload this page.
            </p>
          ) : (
            !isUsed && (
              <p role="status" className="mt-3">
                No job uses it yet. Above, choose one of its models for a job.
              </p>
            )
          )}
          <Field
            key={context}
            label="Context, in tokens"
            button="Save context"
            start={String(context)}
            isNumber
            save={(text) => setContext({ context: Number(text) })}
            doing="Saving…"
          >
            How much of a thread, the book and the reply a model can hold at once. If a model takes less, it gets that. More needs more memory, and a
            long thread then takes longer to read.
          </Field>
        </>
      ) : (
        <Field
          label="Ollama's address"
          button="Connect"
          start={address ?? USUAL}
          save={async (text) => {
            await save({ address: text });
            setChanging(false);
          }}
          doing="Looking for Ollama…"
          cancel={changing ? () => setChanging(false) : undefined}
        >
          This is where the app finds an Ollama on this computer. Start it with OLLAMA_HOST set to 0.0.0.0, so that it listens beyond the computer
          itself. Ollama has no password, so whoever can reach it can use it: let your firewall keep others out.
        </Field>
      )}
    </section>
  );
}

/** A box with a button that saves what is in it, and why that didn't work if it didn't. */
function Field(props: {
  label: string;
  button: string;
  start: string;
  isNumber?: boolean;
  save: (text: string) => Promise<unknown>;
  doing: string;
  cancel?: () => void;
  children: ReactNode;
}) {
  const { label, button, start, isNumber = false, save, doing, cancel, children } = props;
  const id = useId();
  const [text, setText] = useState(start);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit() {
    setSaving(true);
    setProblem(undefined);
    try {
      await save(text.trim());
    } catch (error) {
      setProblem(messageOf(error, "That couldn't be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={id} className="mb-2 block font-medium">
        {label}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="text"
          inputMode={isNumber ? "numeric" : "url"}
          autoComplete="off"
          spellCheck={false}
          value={text}
          readOnly={saving}
          aria-invalid={problem !== undefined}
          onChange={({ target }) => setText(target.value)}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive thumb:h-11"
        />
        <Button type="submit" variant="outline" disabled={saving || text.trim() === "" || (isNumber && text.trim() === start)}>
          {button}
        </Button>
        {cancel && (
          <Button type="button" variant="ghost" disabled={saving} onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
      {saving && (
        <p role="status" className="mt-2 text-muted-foreground">
          {doing}
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-destructive">
          {problem}
        </p>
      )}
      <p className="mt-2 text-muted-foreground">{children}</p>
    </form>
  );
}
