import { useSyncExternalStore } from "react";

// The same width as Tailwind's `max-md`.
const NARROW = "(width < 48rem)";
const TOUCH = "(pointer: coarse)";
// The same as `thumb` in globals.css.
const THUMB = `${NARROW}, ${TOUCH}`;

/** Whether the window is so narrow that it shows one thing at a time. */
export const isNarrow = () => matchMedia(NARROW).matches;

/** The same, also once the window has been resized or the phone turned. */
export const useNarrow = () => useMedia(NARROW);

/**
 * Whether the Learner writes on the screen. A phone or tablet with a real keyboard says so too,
 * because a page can't ask. Taking that for a touch keyboard never sends an unfinished message.
 */
export const useTouch = () => useMedia(TOUCH);

/** Whether buttons have to be large enough for a thumb. */
export const useThumb = () => useMedia(THUMB);

function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const media = matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => matchMedia(query).matches,
  );
}
