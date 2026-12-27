"use client";

import { useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";
import { useTimeZone } from "@/lib/calendar";
import { nothingToLose } from "@/lib/unsaved";

/** Tells the app which time zone the Learner is in, because review dates go by their calendar. It shows nothing. */
export function TimeZone() {
  const report = useMutation(api.settings.reportTimeZone);
  const timeZone = useTimeZone();

  useEffect(() => {
    // One that the app doesn't know changes nothing, so the last one stays.
    const tell = () => void nothingToLose(report({ timeZone })).catch(() => undefined);
    tell();
    // The Learner may come back from a device in another time zone.
    addEventListener("focus", tell);
    return () => removeEventListener("focus", tell);
  }, [report, timeZone]);

  return null;
}
