"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Choice } from "@/components/choice";
import { messageOf } from "@/lib/message-of";

type Lead = FunctionReturnType<typeof api.threads.get>["lead"];

const LEADS: [Lead, string][] = [
  ["learner", "You lead"],
  ["tutor", "Tutor leads"],
];

/** The switch between the Learner and the tutor. It counts from the next message on. */
export function WhoLeads({ thread, lead }: { thread: Id<"threads">; lead: Lead }) {
  const [problem, setProblem] = useState<string>();
  const setLead = useMutation(api.threads.setLead).withOptimisticUpdate((store, { thread, lead }) => {
    const now = store.getQuery(api.threads.get, { thread });
    if (now) store.setQuery(api.threads.get, { thread }, { ...now, lead });
  });

  async function change(lead: Lead) {
    setProblem(undefined);
    try {
      await setLead({ thread, lead });
    } catch (error) {
      setProblem(messageOf(error, "That couldn't be changed. Try again."));
    }
  }

  return (
    <>
      <Choice name="Who leads" options={LEADS} chosen={lead} onChoose={(lead) => void change(lead)} />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </>
  );
}

/** Marks the place in the Thread from which someone else leads. */
export function LeadChange({ lead }: { lead: Lead }) {
  return (
    <p className="flex items-center gap-3 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      {lead === "tutor" ? "The tutor leads from here" : "You lead from here"}
    </p>
  );
}
