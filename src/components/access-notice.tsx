"use client";

import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { ProblemText } from "@/components/problem";

/** Says on every page, before anything is written, if the tutor can't answer. */
export function AccessNotice() {
  const check = useAction(api.access.check);
  const [problem, setProblem] = useState<FunctionReturnType<typeof api.access.check>>(null);

  useEffect(() => {
    // If the check itself fails, a message will say what is wrong.
    const look = () => void check().then(setProblem, () => undefined);
    look();
    // The Learner comes back from the terminal where they signed in.
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [check]);

  if (!problem) return null;
  return (
    <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">
      <ProblemText {...problem} />
    </p>
  );
}
