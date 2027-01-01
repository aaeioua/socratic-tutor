"use client";

import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useState } from "react";
import { api } from "../../convex/_generated/api";
import { freeLeft } from "../../convex/freeModels";
import { capUsed } from "../../convex/spendingLimit";
import { AskDialog } from "@/components/ask-dialog";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";
import { useNow } from "@/lib/use-now";

type Key = FunctionReturnType<typeof api.openRouterKey.get>;

// Where keys are made, and where the spending limit of each is set.
const KEYS_PAGE = "https://openrouter.ai/settings/keys";

/** The Learner's key for OpenRouter: entered, replaced or removed. No more than its end is ever shown again. `isUsed` says if it does any job. */
export function OpenRouterKey({ lastFour, hasCap, cap, free, isMissing, isUsed }: Key & { isUsed: boolean }) {
  const id = useId();
  const [replacing, setReplacing] = useState(false);
  return (
    <section aria-labelledby={id} className="mt-8 border-t pt-8 text-sm">
      <h2 id={id} className="text-base font-semibold">
        OpenRouter
      </h2>
      <p className="mt-1 text-muted-foreground">
        With a key from OpenRouter, models of many makers can do these jobs. You pay OpenRouter for what you use. Your messages, and what the
        model needs of your sources, go to OpenRouter and to the service that runs the model. Each request forbids them to train on it, unless
        you allow that for a free model. Free models cost nothing, but are often slow or busy.
      </p>
      {isMissing && (
        <p role="alert" className="mt-3 text-destructive">
          A backup never holds a key, so your OpenRouter key has to be entered again.
        </p>
      )}
      {lastFour && !replacing ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p>
            Your key ends in <span className="font-mono">{lastFour}</span>.
          </p>
          <Button variant="outline" size="sm" onClick={() => setReplacing(true)}>
            Replace key
          </Button>
          <RemoveKey />
        </div>
      ) : (
        <EnterKey onSaved={() => setReplacing(false)} cancel={lastFour ? () => setReplacing(false) : undefined} />
      )}
      {lastFour && <UseOfKey key={lastFour} cap={cap} free={free} />}
      {lastFour && !isUsed && (
        <p role="status" className="mt-3">
          No job uses it yet. Above, choose to use OpenRouter for all three jobs, or find a model for one of them.
        </p>
      )}
      {lastFour && hasCap === false && (
        <p role="status" className="mt-3">
          This key has no spending limit. It works without one, but a monthly limit keeps a long book from costing more than you meant to spend.{" "}
          <KeysPage>Set a limit on OpenRouter</KeysPage>
        </p>
      )}
    </section>
  );
}

/** How much of the key's spending limit is used and how many free requests are left today, or that the key doesn't work any more. It is looked up when the Learner comes to the page. */
function UseOfKey({ cap, free }: Pick<Key, "cap" | "free">) {
  const now = useNow();
  const refresh = useAction(api.openRouterKey.refresh);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    const look = () =>
      void nothingToLose(refresh()).then(
        () => setProblem(undefined),
        (error: unknown) => setProblem(messageOf(error, "The app couldn't look up how much is used.")),
      );
    look();
    // The Learner may come back from changing the limit on OpenRouter.
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [refresh]);
  return (
    <>
      {cap && <p className="mt-3">{capUsed(cap)}.</p>}
      {free && (
        <p className="mt-3">
          {freeLeft(free, now)} of {free.limit} free requests left today.
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-3 text-destructive">
          {problem}
        </p>
      )}
    </>
  );
}

/** A box that has a key checked as soon as it is pasted. */
function EnterKey({ onSaved, cancel }: { onSaved: () => void; cancel?: () => void }) {
  const id = useId();
  const saveKey = useAction(api.openRouterKey.save);
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save(key: string) {
    setText(key);
    setChecking(true);
    setProblem(undefined);
    try {
      await saveKey({ key });
      setText("");
      onSaved();
    } catch (error) {
      setProblem(messageOf(error, "The key couldn't be checked. Try again."));
    } finally {
      setChecking(false);
    }
  }

  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save(text);
      }}
    >
      <label htmlFor={id} className="mb-2 block font-medium">
        OpenRouter key
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="password"
          autoComplete="off"
          placeholder="Paste it here"
          value={text}
          readOnly={checking}
          aria-invalid={problem !== undefined}
          onChange={({ target }) => setText(target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text").trim();
            event.preventDefault();
            if (pasted && !checking) void save(pasted);
          }}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive thumb:h-11"
        />
        <Button type="submit" variant="outline" disabled={checking || text.trim() === ""}>
          Save key
        </Button>
        {cancel && (
          <Button type="button" variant="ghost" disabled={checking} onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
      {checking && (
        <p role="status" className="mt-2 text-muted-foreground">
          Checking the key…
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-destructive">
          {problem}
        </p>
      )}
      <p className="mt-2 text-muted-foreground">
        <KeysPage>Make a key on OpenRouter</KeysPage> It is best to give it a monthly spending limit there.
      </p>
    </form>
  );
}

function RemoveKey() {
  const [isOpen, setIsOpen] = useState(false);
  const remove = useAction(api.openRouterKey.remove);
  return (
    <AskDialog
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <Button variant="outline" size="sm">
          Remove key…
        </Button>
      }
      title="Remove your OpenRouter key?"
      confirm="Remove key"
      isReady
      act={() => remove({})}
    >
      <p>Jobs that a model on OpenRouter does wait until you enter a key again or choose another model.</p>
      <p>The key still works elsewhere until you delete it on OpenRouter.</p>
    </AskDialog>
  );
}

function KeysPage({ children }: { children: string }) {
  return (
    <>
      <a href={KEYS_PAGE} target="_blank" rel="noopener noreferrer" className="text-foreground underline">
        {children}
      </a>
      .
    </>
  );
}
