import { useRef, useState } from "react";
import { messageOf } from "@/lib/message-of";

// How long the Learner pauses before what they wrote is saved.
const SAVE_AFTER_MS = 800;

/** A text that is saved while the Learner writes. `written` is the one that is saved now. */
export function useSavedText(written: string, write: (text: string) => Promise<unknown>) {
  // What the Learner is changing it to, until that is saved.
  const [draft, setDraft] = useState<string>();
  const [wasSaved, setWasSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  // It goes on when the Learner leaves the page, so nothing is lost by that.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Returns whether it is saved. */
  const save = async (text: string) => {
    timer.current = undefined;
    try {
      await write(text);
      setProblem(undefined);
      setWasSaved(true);
      // Unless they have gone on writing.
      setDraft((now) => (now === text ? undefined : now));
      return true;
    } catch (error) {
      setProblem(messageOf(error, "This couldn't be saved. Change it to try again."));
      return false;
    }
  };

  const change = (text: string) => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(text), SAVE_AFTER_MS);
  };
  /** Saves without waiting for a pause. Returns whether all of it is saved. */
  const saveNow = async () => {
    if (draft === undefined) return true;
    clearTimeout(timer.current);
    return await save(draft);
  };

  const state = draft !== undefined ? ("saving" as const) : wasSaved ? ("saved" as const) : undefined;
  return { text: draft ?? written, problem, state, change, saveNow };
}
