"use client";

import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { Block, Code } from "@/components/code";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

const USUAL = "host.docker.internal:11434";

type Props = FunctionReturnType<typeof api.ollamaAddress.get> & {
  /** What the Learner runs Compose with. */
  engine: string;
  /** Whether it does any job. */
  isUsed: boolean;
  /** Whether it has no model that can. */
  hasNone: boolean;
};

/** Which Ollama the app uses, how to get one or a model for it, and how much context its models get. */
export function Ollama({ address, isBeside, context, engine, isUsed, hasNone }: Props) {
  const id = useId();
  const [changing, setChanging] = useState(false);
  const save = useAction(api.ollamaAddress.save);
  const remove = useMutation(api.ollamaAddress.remove);
  const setContext = useMutation(api.ollamaAddress.setContext);
  const isThere = address !== undefined || isBeside;
  return (
    <section aria-labelledby={id} className="mt-8 border-t pt-8 text-sm">
      <h2 id={id} className="text-base font-semibold">
        Ollama
      </h2>
      <p className="mt-1 text-muted-foreground">
        Models in your own Ollama can do these jobs too. They cost nothing, and what they are sent goes nowhere but to the computer that Ollama
        runs on. Without a graphics card, a reply can take many minutes.
      </p>
      {isThere && !changing ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {address ? (
              <p>
                Ollama is at <span className="font-mono">{address}</span>.
              </p>
            ) : (
              <p>Ollama runs beside the app.</p>
            )}
            <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
              {address ? "Change address" : "Use another Ollama"}
            </Button>
            {address && (
              <ActionButton act={() => remove({})} otherwise="That couldn't be changed. Try again.">
                Remove address
              </ActionButton>
            )}
          </div>
          {address && isBeside && (
            <p className="mt-3 text-muted-foreground">Another one runs beside the app. Remove the address to use that one.</p>
          )}
          {hasNone ? (
            <p role="status" className="mt-3">
              No model that can do a job is installed there.
              {address && " Get one with “ollama pull” and its name, then reload this page."}
            </p>
          ) : (
            !isUsed && (
              <p role="status" className="mt-3">
                No job uses it yet. Above, choose one of its models for a job.
              </p>
            )
          )}
          {!address && <GetModel engine={engine} />}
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
        <>
          {!isBeside && (
            <>
              <RunBeside engine={engine} />
              {address && <p className="mt-2">Then remove the address here, or the app goes on with the Ollama there.</p>}
              <h3 className="mt-6 font-medium">On this computer itself</h3>
            </>
          )}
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
            This is where the app finds an Ollama that runs on this computer itself. Start it with OLLAMA_HOST set to 0.0.0.0, so that it listens
            beyond the computer. Ollama has no password, so whoever can reach it can use it: let your firewall keep others out.
          </Field>
        </>
      )}
    </section>
  );
}

/** How to have Compose start one. */
const RunBeside = ({ engine }: { engine: string }) => (
  <div className="mt-4">
    <h3 className="font-medium">Beside the app (recommended)</h3>
    <p className="mt-1">
      Ollama has no password, and one beside the app can&apos;t be reached from your network. In the app&apos;s folder, put this line in the
      file <Code>.env</Code>. Make the file if there is none:
    </p>
    <Block>COMPOSE_PROFILES=ollama</Block>
    <p>Then run this there. The first time, it downloads several gigabytes:</p>
    <Block>{`${engine} compose up -d --force-recreate`}</Block>
    <p className="text-muted-foreground">It doesn&apos;t use a graphics card unless you set that up yourself.</p>
  </div>
);

/** How to install a model in the one beside the app. */
const GetModel = ({ engine }: { engine: string }) => (
  <div className="mt-3">
    <p>
      To get a model, run this in the app&apos;s folder, with a name from{" "}
      <a href="https://ollama.com/library" target="_blank" rel="noopener noreferrer" className="wrap-anywhere underline">
        https://ollama.com/library
      </a>{" "}
      in place of <Code>MODEL</Code>. Then reload this page:
    </p>
    <Block>{`${engine} compose exec ollama ollama pull MODEL`}</Block>
    <p className="text-muted-foreground">
      Small models often can&apos;t keep track of what you know, so test one before you rely on it. This Ollama doesn&apos;t use a graphics card
      unless you set that up yourself.
    </p>
  </div>
);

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
