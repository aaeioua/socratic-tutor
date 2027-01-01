"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { modelName } from "@/lib/model-name";
import { useNow } from "@/lib/use-now";

type Used = FunctionReturnType<typeof api.extraUsage.get>[number];

/** On every page, asks whether the app may use paid extra usage on the Learner's Claude plan, once the plan has begun to. */
export function ExtraUsageQuestion() {
  return useUsed()
    .filter(({ extra }) => extra === "asks")
    .map((used) => (
      <div key={used.model ?? "all"} role="alert" className="border-b px-4 py-2 text-sm">
        <p>
          {whatIsUsedUp(used)}, and your plan goes on with paid extra usage. One message may have been charged already. Nothing more is sent to{" "}
          {used.model ? modelName(used.model) : "Claude"} until you allow it. {returns(used)}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Answer {...used} isAllowed />
          <Answer {...used} isAllowed={false} />
        </div>
      </div>
    ));
}

/** Under Models, what the Learner answered, which they can change until the allowance returns. */
export function ExtraUsageAnswer() {
  return useUsed()
    .filter(({ extra }) => extra !== "asks")
    .map((used) => (
      <div key={used.model ?? "all"} className="mt-6 flex flex-wrap items-center gap-2 text-sm">
        <p>
          {whatIsUsedUp(used)}. You {used.extra === "allowed" ? "allowed" : "didn't allow"} paid extra usage until it returns. {returns(used)}
        </p>
        <Answer {...used} isAllowed={used.extra !== "allowed"} />
      </div>
    ));
}

/** Those that haven't returned since the page was opened. */
function useUsed() {
  const now = useNow();
  return (useQuery(api.extraUsage.get) ?? []).filter(({ until }) => until > now);
}

const whatIsUsedUp = ({ model }: Used) => `Your Claude allowance${model ? ` for ${modelName(model)}` : ""} is used up`;
const returns = ({ until }: Used) => `It resets ${new Date(until).toLocaleString()}.`;

function Answer({ model, isAllowed }: Used & { isAllowed: boolean }) {
  const answer = useMutation(api.extraUsage.answer);
  return (
    <ActionButton act={() => answer({ model, isAllowed })} otherwise="That couldn't be saved. Try again.">
      {isAllowed ? "Use paid extra usage" : "Don't use it"}
    </ActionButton>
  );
}
