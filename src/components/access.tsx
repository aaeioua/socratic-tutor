"use client";

import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { freeLeft, freeUsedUp, isNearlyOut } from "../../convex/freeModels";
import { isNearCap, whyKept } from "../../convex/spendingLimit";
import { sure } from "../../convex/checks";
import { ProblemText } from "@/components/problem";
import { nothingToLose } from "@/lib/unsaved";
import { useNow } from "@/lib/use-now";
import { useOpenProject } from "@/lib/use-open-project";

/** How the sign-in to Claude stands. */
type Found = FunctionReturnType<typeof api.access.check>;
/** Who tutors here, and what keeps OpenRouter from it if it is asked. */
type Tutoring = FunctionReturnType<typeof api.access.tutoring>;

// How often an open page looks again: while all is well, and while it shows a line.
const LOOK_EVERY = 60 * 60_000;
const LOOK_SOON = 60_000;

const AccessContext = createContext<{ claude: Found; tutoring?: Tutoring }>({ claude: null });

/** Looks on every page whether the tutor can answer, once for all that shows it. */
export function AccessCheck({ children }: { children: ReactNode }) {
  const check = useAction(api.access.check);
  const project = useOpenProject();
  // Of no Project until it is known which one is open, because that one may have its own model.
  const tutoring = useQuery(api.access.tutoring, project === undefined ? "skip" : { project: project?._id });
  const usesClaude = tutoring?.usesClaude ?? false;
  const [access, setAccess] = useState<Found>(null);
  const every = access ? LOOK_SOON : LOOK_EVERY;
  const endsAt = access && "endsAt" in access ? access.endsAt : undefined;

  useEffect(() => {
    // Nobody has to sign in to what they don't use.
    if (!usesClaude) return;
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
  }, [check, every, endsAt, usesClaude]);

  return <AccessContext value={{ claude: usesClaude ? access : null, tutoring }}>{children}</AccessContext>;
}

/** Says on every page, before anything is written, if the tutor can't answer. */
export function AccessNotice() {
  const { claude, tutoring } = useContext(AccessContext);
  const ofClaude = claude && "problem" in claude ? claude.problem : undefined;
  const problem = tutoring?.isOnClaude ? ofClaude : tutoring?.problem;
  if (!problem) return null;
  return (
    <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">
      <ProblemText {...problem} />
    </p>
  );
}

/** Above the message box, what is left of the OpenRouter key's spending limit or of today's free requests, once that is little. */
export function NearLimit() {
  const { tutoring } = useContext(AccessContext);
  // So that it goes once the limit is reset.
  const now = useNow();
  const { cap, free } = tutoring ?? {};
  const isLow = free && isNearlyOut(free, now);
  if (!isLow && !(cap && isNearCap(cap, now))) return null;
  const left = free && freeLeft(free, now);
  return (
    <p role="status" className="mb-2 text-sm text-muted-foreground">
      {isLow && left ? `${left} free ${left === 1 ? "request" : "requests"} left today.` : <ProblemText {...(free ? freeUsedUp(free.resetsAt) : whyKept(sure(cap)))} />}
    </p>
  );
}

/** There only in the last days of the sign-in. */
export function SignInEnds() {
  const { claude: access } = useContext(AccessContext);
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
