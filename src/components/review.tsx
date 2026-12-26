"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import type { Message } from "@/components/own-message";
import { ProblemText } from "@/components/problem";
import { useToday } from "@/lib/calendar";
import { usePanel } from "@/lib/reader";

/** The line above a Thread that offers a Review, or to go on with the one that isn't finished. Nothing comes of ignoring it. */
export function ReviewOffer({ project }: { project: Id<"projects"> }) {
  const router = useRouter();
  const { closePanel } = usePanel();
  const today = useToday();
  const offer = useQuery(api.reviews.offer, { project, today });
  const begin = useMutation(api.reviews.begin);
  if (!offer) return null;

  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm">
      <p className="font-medium">{offer.count} to review</p>
      <ActionButton
        label={offer.unfinished ? "Go on with your Review" : "Start a Review"}
        act={async () => {
          const thread = await begin({ project, today });
          // Its pages have the answers.
          closePanel();
          router.push(`/projects/${project}/threads/${thread}`);
        }}
        otherwise="The Review couldn't be opened. Try again."
      >
        {offer.unfinished ? "Go on" : "Start"}
      </ActionButton>
    </div>
  );
}

type Progress = NonNullable<FunctionReturnType<typeof api.threads.get>["review"]>;

/** Above a Review: how far it has got. */
export function ReviewProgress({ n, of, isDone }: Progress) {
  return (
    <p className="shrink-0 border-b px-4 py-2 text-sm text-muted-foreground">
      {isDone ? "Review, done" : `Review, question ${n} of ${of}`}
    </p>
  );
}

/** In place of the first question, if the tutor couldn't ask it or was stopped before. */
export function ReviewNotBegun({ _id, problem }: Message) {
  const sendAgain = useMutation(api.messages.sendAgain);
  return (
    <>
      <p className="text-sm text-destructive">
        The Review hasn&apos;t begun. {problem && <ProblemText {...problem} />}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton act={() => sendAgain({ message: _id, text: "" })} otherwise="The Review couldn't be begun. Try again.">
          Begin
        </ActionButton>
      </div>
    </>
  );
}
