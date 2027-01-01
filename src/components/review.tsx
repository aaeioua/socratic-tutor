"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import type { Message } from "@/components/own-message";
import { ContinueOn } from "@/components/continue-on";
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
        label={offer.unfinished ? "Go on with your review" : "Start a review"}
        act={async () => {
          const thread = await begin({ project, today });
          // Its pages have the answers.
          closePanel();
          router.push(`/projects/${project}/threads/${thread}`);
        }}
        otherwise="The review couldn't be opened. Try again."
      >
        {offer.unfinished ? "Go on" : "Start"}
      </ActionButton>
    </div>
  );
}

/** Beside a Project in a list: how much there is to review, the same as in the line above its Threads. */
export function ToReview({ project }: { project: Id<"projects"> }) {
  const offer = useQuery(api.reviews.offer, { project, today: useToday() });
  if (!offer) return null;
  return <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">{offer.count} to review</span>;
}

/** At the end of a Review that is done, if there is more to review. It doesn't say how much. */
export function FiveMore({ thread }: { thread: Id<"threads"> }) {
  const { closePanel } = usePanel();
  const today = useToday();
  const hasMore = useQuery(api.reviews.hasMore, { thread, today });
  const goOn = useMutation(api.reviews.goOn);
  if (!hasMore) return null;

  return (
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <ActionButton
        act={async () => {
          await goOn({ thread, today });
          // Its pages have the answers.
          closePanel();
        }}
        otherwise="The review couldn't go on. Try again."
      >
        Five more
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

/** In place of the first question, or the first of five more, if the tutor couldn't ask it or was stopped before. */
export function ReviewNotBegun({ _id, problem }: Message) {
  const sendAgain = useMutation(api.messages.sendAgain);
  return (
    <>
      <p className="text-sm text-destructive">
        The review hasn&apos;t begun. {problem && <ProblemText {...problem} />}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton act={() => sendAgain({ message: _id, text: "" })} otherwise="The review couldn't be begun. Try again.">
          Begin
        </ActionButton>
        {problem && <ContinueOn job="tutoring" problem={problem} waiting={{ message: _id, text: "" }} />}
      </div>
    </>
  );
}
