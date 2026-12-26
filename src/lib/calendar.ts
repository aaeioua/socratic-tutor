import { useSyncExternalStore } from "react";
import { dayIn } from "../../convex/reviewDates";
import type { Day } from "../../convex/reviewDates";

// How often an open page looks whether the day or the time zone has changed.
const LOOK_EVERY = 10_000;

/** The browser's time zone, also after the system moves to another. */
export function useTimeZone() {
  return useSyncExternalStore(subscribe, timeZone);
}

/** The day it is in the browser's time zone, also once a page left open is past midnight. */
export function useToday() {
  return useSyncExternalStore(subscribe, today);
}

function subscribe(onChange: () => void) {
  const looking = setInterval(onChange, LOOK_EVERY);
  // A computer that slept may be on another day.
  addEventListener("focus", onChange);
  return () => {
    clearInterval(looking);
    removeEventListener("focus", onChange);
  };
}

function timeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function today(): Day {
  return dayIn(timeZone())(Date.now());
}
