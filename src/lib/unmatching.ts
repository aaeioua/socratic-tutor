import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";

type Unmatching = "waiting" | FunctionReturnType<typeof api.unmatchStep.notTheSame>;

// Kept apart from the page's parts, so that the wait still shows if the Learner looks at something else meanwhile.
let unmatching: ReadonlyMap<string, Unmatching> = new Map();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(key: string, now: Unmatching) {
  unmatching = new Map(unmatching).set(key, now);
  for (const listener of listeners) listener();
}

/** Has a Chapter's version of a Concept be one of its own, and says how far that has got. */
export function useUnmatching(concept: Id<"concepts">, chapter: Id<"chapters">) {
  const notTheSame = useAction(api.unmatchStep.notTheSame);
  const key = `${concept} ${chapter}`;
  const state = useSyncExternalStore(subscribe, () => unmatching.get(key), () => undefined);

  async function begin() {
    set(key, "waiting");
    try {
      // The app goes on with it if the page is closed.
      set(key, await nothingToLose(notTheSame({ concept, chapter })));
    } catch (error) {
      set(key, { problem: { message: messageOf(error, "The app couldn't ask for this chapter's version.") } });
    }
  }

  return { state, begin };
}

/** The Concepts that came of this one's matches since the page was opened. */
export function useCameOf(concept: Id<"concepts">) {
  const all = useSyncExternalStore(subscribe, () => unmatching, () => unmatching);
  return [...all].flatMap(([key, state]) =>
    key.startsWith(`${concept} `) && state !== "waiting" && "concept" in state ? [state.concept] : [],
  );
}
