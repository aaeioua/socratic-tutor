import { useEffect, useState } from "react";

const EVERY_MS = 60_000;

/** The time, to the minute, for what a page stops showing once its time is over. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const looking = setInterval(() => setNow(Date.now()), EVERY_MS);
    return () => clearInterval(looking);
  }, []);
  return now;
}
