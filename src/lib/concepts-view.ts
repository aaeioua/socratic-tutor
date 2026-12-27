import { useSyncExternalStore } from "react";

export type ConceptsView = "list" | "map";

const KEY = "concepts-view";

/** Whether the Concepts show as a list or drawn as a map, and a way to choose. The browser remembers it. */
export function useConceptsView() {
  return [useSyncExternalStore(subscribe, read), choose] as const;
}

function subscribe(onChange: () => void) {
  addEventListener("storage", onChange);
  return () => removeEventListener("storage", onChange);
}

function read(): ConceptsView {
  return localStorage.getItem(KEY) === "map" ? "map" : "list";
}

function choose(view: ConceptsView) {
  localStorage.setItem(KEY, view);
  // Browsers only tell the other tabs.
  dispatchEvent(new StorageEvent("storage"));
}
