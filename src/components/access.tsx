"use client";

import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { ProblemText } from "@/components/problem";
import { nothingToLose } from "@/lib/unsaved";

type Found = FunctionReturnType<typeof api.access.check>;

// How often an open page looks again: while all is well, and while it shows a line.
const LOOK_EVERY = 60 * 60_000;
const LOOK_SOON = 60_000;

const AccessContext = createContext<Found>(null);

/** Looks on every page whether the tutor can answer, once for all that shows it. */
export function AccessCheck({ children }: { children: ReactNode }) {
  const check = useAction(api.access.check);
  const [access, setAccess] = useState<Found>(null);
  const every = access ? LOOK_SOON : LOOK_EVERY;
  const endsAt = access && "endsAt" in access ? access.endsAt : undefined;

  useEffect(() => {
    // If the check itself fails, what was last known stays, and a message will say what is wrong.
    const look = (resume: boolean) => void nothingToLose(check({ resume })).then(setAccess, () => undefined);
    const lookAgain = () => look(false);
    // The Learner comes back from the terminal where they signed in.
    const comeBack = () => look(true);
    look(true);
    const looking = setInterval(lookAgain, every);
    const atEnd = endsAt === undefined ? undefined : setTimeout(lookAgain, endsAt - Date.now());
    window.addEventListener("focus", comeBack);
    return () => {
      clearInterval(looking);
      clearTimeout(atEnd);
      window.removeEventListener("focus", comeBack);
    };
  }, [check, every, endsAt]);

  return <AccessContext value={access}>{children}</AccessContext>;
}

/** Says on every page, before anything is written, if the tutor can't answer. */
export function AccessNotice() {
  const access = useContext(AccessContext);
  if (!access || !("problem" in access)) return null;
  return (
    <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">
      <ProblemText {...access.problem} />
    </p>
  );
}

/** There only in the last days of the sign-in. */
export function SignInEnds() {
  const access = useContext(AccessContext);
  if (!access || !("endsAt" in access)) return null;
  const when = new Date(access.endsAt).toLocaleString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <p role="status" className="mb-4 text-xs">
      <ProblemText
        message={`Your Claude sign-in ends on ${when}. To sign in again, run this in the app's folder:`}
        command={access.command}
      />
    </p>
  );
}
