import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark";

const KEY = "theme";

/** The Learner's theme, and a way to choose another. The browser remembers it. */
export function useTheme() {
  return [useSyncExternalStore(subscribe, read), choose] as const;
}

function subscribe(onChange: () => void) {
  addEventListener("storage", onChange);
  return () => removeEventListener("storage", onChange);
}

function read(): Theme {
  try {
    const theme = localStorage.getItem(KEY);
    if (theme === "light" || theme === "dark") return theme;
  } catch {
    // The browser keeps nothing for this page.
  }
  return "auto";
}

function choose(theme: Theme) {
  if (theme === "auto") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, theme);
  // Browsers only tell the other tabs. This tells the script in the layout and each control here.
  dispatchEvent(new StorageEvent("storage"));
}
