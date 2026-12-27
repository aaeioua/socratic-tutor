import { useState } from "react";
import { messageOf } from "@/lib/message-of";

/** A name, or another short text, that the Learner can change in a text box and take back. `rename` saves one, or throws. */
export function useRename(name: string, rename: (name: string) => Promise<unknown>) {
  // What the Learner is changing it to, until that is saved.
  const [draft, setDraft] = useState<string>();
  const [before, setBefore] = useState<string>();
  const [problem, setProblem] = useState<string>();

  const save = async () => {
    if (draft === undefined) return;
    setProblem(undefined);
    try {
      if (draft.trim() !== name) {
        await rename(draft);
        setBefore(name);
      }
      // Unless they have gone on typing.
      setDraft((now) => (now === draft ? undefined : now));
    } catch (error) {
      setProblem(messageOf(error, "That couldn't be saved. Try again."));
    }
  };
  const cancel = () => {
    setDraft(undefined);
    setProblem(undefined);
  };
  const undo = async () => {
    if (before === undefined) return;
    await rename(before);
    setBefore(undefined);
  };
  // The name it had shows only once the new one is saved.
  return { draft, setDraft, save, cancel, problem, before: draft === undefined ? before : undefined, undo };
}
