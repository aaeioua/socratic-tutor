import { useEffect, useState } from "react";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";

/** Looks something up when the Learner comes to the page, and when they come back to it. Returns why that failed, if it did: `otherwise`, if the error doesn't say. */
export function useLook(look: () => Promise<unknown>, otherwise: string) {
  const [problem, setProblem] = useState<string>();
  const [isLooking, setIsLooking] = useState(true);
  useEffect(() => {
    const again = () =>
      void nothingToLose(look())
        .then(
          () => setProblem(undefined),
          (error: unknown) => setProblem(messageOf(error, otherwise)),
        )
        .finally(() => setIsLooking(false));
    again();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [look, otherwise]);
  return { problem, isLooking };
}
