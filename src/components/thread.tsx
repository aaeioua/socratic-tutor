"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Fragment, memo } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { JUST_TELL_ME } from "../../convex/policy";
import { NearCap } from "@/components/access";
import { ActionButton } from "@/components/action-button";
import { Citations } from "@/components/citation";
import { Markdown } from "@/components/markdown";
import { MessageBox } from "@/components/message-box";
import { CurrentConcept, ResultLine } from "@/components/mastery";
import { NextStep } from "@/components/next-step";
import { Offer } from "@/components/offer";
import { SentMessage, WaitingMessage } from "@/components/own-message";
import type { Message } from "@/components/own-message";
import { SentPhotos } from "@/components/photo";
import { ProblemText } from "@/components/problem";
import { ReportReply } from "@/components/report-reply";
import { FiveMore, ReviewNotBegun, ReviewOffer, ReviewProgress } from "@/components/review";
import { StartedChapter } from "@/components/started-chapter";
import { StartedGoal } from "@/components/started-goal";
import { Button } from "@/components/ui/button";
import { LeadChange, WhoLeads } from "@/components/who-leads";
import { cn } from "@/lib/utils";
import { sure } from "../../convex/checks";

// Few, because all of these are sent again each time a reply grows.
const SHOWN_AT_FIRST = 20;

export function Thread({ id, project }: { id: Id<"threads">; project: Id<"projects"> }) {
  const send = useMutation(api.messages.send);
  const stop = useMutation(api.messages.stop);
  const thread = useQuery(api.threads.get, { thread: id });
  const hasBook = useQuery(api.sources.list, { project })?.length !== 0;
  const { results, status, loadMore } = usePaginatedQuery(
    api.messages.list,
    { thread: id },
    { initialNumItems: SHOWN_AT_FIRST },
  );
  const latest = results[0];
  const unfinished = latest?.status === "writing" || latest?.startsAgain === true;
  const lastLead = results.find(({ lead }) => lead)?.lead;

  return (
    <>
      {thread && (thread.review ? <ReviewProgress {...thread.review} /> : <ReviewOffer project={project} />)}
      {thread?.concept && <CurrentConcept {...thread.concept} />}
      {thread?.chapter && (
        <p className="shrink-0 truncate border-b px-4 py-2 text-sm font-medium">{thread.chapter}</p>
      )}
      {/* Reversed, so that it opens at the end and stays there as a reply grows. */}
      <div data-thread-scroller className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto mb-auto w-full max-w-2xl px-4 py-6">
          {status === "CanLoadMore" && (
            <Button variant="outline" className="mb-6" onClick={() => loadMore(50)}>
              Show earlier messages
            </Button>
          )}
          <StartedChapter thread={id} />
          <StartedGoal thread={id} project={project} />
          <ol aria-label="Messages" className="space-y-6">
            {results.toReversed().map((message) => (
              <Fragment key={message._id}>
                {changesLead(message, results) && (
                  <li>
                    <LeadChange lead={sure(message.lead)} />
                  </li>
                )}
                {/* Between the answer and the reply that judged it. */}
                {message.result && (
                  <li className="-mt-4 text-right">
                    <ResultLine reply={message._id} {...message.result} />
                  </li>
                )}
                <MessageItem
                  message={message}
                  isLatest={message === latest}
                  busy={unfinished}
                />
              </Fragment>
            ))}
          </ol>
          {/* Until the next message, from which it counts. */}
          {thread && lastLead && thread.lead !== lastLead && (
            <div className="mt-6">
              <LeadChange lead={thread.lead} />
            </div>
          )}
          {thread && !unfinished && <NextStep thread={id} chosen={thread.chosen} offer={thread.offer} />}
          {thread?.review?.isDone && !unfinished && <FiveMore thread={id} />}
          <p role="status" className="mt-2 h-5 text-sm text-muted-foreground">
            {latest?.waitsFor && `${latest.waitsFor.message} Trying again…`}
            {latest?.status === "writing" &&
              !latest.waitsFor &&
              (latest.isLookingUp && hasBook ? "Looking in your book…" : "The tutor is writing…")}
            {latest?.startsAgain && "The reply was cut off. A new one starts in a few seconds…"}
          </p>
        </div>
      </div>
      <MessageBox
        project={project}
        onSend={(text, photos) => send({ thread: id, text, photos })}
        onStop={unfinished ? () => stop({ thread: id }) : undefined}
      >
        <NearCap />
        {thread && !thread.review && <WhoLeads thread={id} lead={thread.lead} />}
        {thread?.isAsking && !unfinished && (
          <ActionButton
            className="ml-auto"
            act={() => send({ thread: id, text: JUST_TELL_ME })}
            otherwise="That couldn't be sent. Try again."
          >
            {JUST_TELL_ME}
          </ActionButton>
        )}
      </MessageBox>
    </>
  );
}

/** Whether someone else led when the Learner sent the message before this one. The newest comes first. */
function changesLead(message: Message, messages: Message[]) {
  const before = messages.slice(messages.indexOf(message) + 1).find(({ lead }) => lead);
  return message.lead !== undefined && before !== undefined && message.lead !== before.lead;
}

// Memoised by its text, so that a growing reply doesn't typeset the others again.
const MessageText = memo(Markdown);

function MessageItem(props: { message: Message; isLatest: boolean; busy: boolean }) {
  const { _id, role, shown, photos, status, problem, startsAgain, citations, beginsReview } = props.message;
  const writeAgain = useMutation(api.messages.writeAgain);
  if (beginsReview) {
    return (
      <li aria-label="The review">
        <ReviewNotBegun {...props.message} />
      </li>
    );
  }

  return (
    <li
      aria-label={role === "learner" ? "You" : "Tutor"}
      className={cn(role === "learner" && "ml-auto w-fit max-w-[85%] rounded-lg bg-accent px-4 py-2")}
    >
      {photos && <SentPhotos urls={photos} />}
      {status === "waiting" ? (
        <WaitingMessage {...props.message} busy={props.busy}>
          <MessageText text={shown} />
        </WaitingMessage>
      ) : role === "learner" ? (
        <SentMessage {...props.message}>
          <MessageText text={shown} />
        </SentMessage>
      ) : (
        <div className={cn(status === "cut_off" && "opacity-50")}>
          <Citations of={citations}>
            <MessageText text={shown} />
          </Citations>
        </div>
      )}
      {status === "stopped" && <p className="mt-2 text-sm text-muted-foreground">Stopped.</p>}
      {status === "cut_off" && problem && (
        <p className="mt-2 text-sm text-destructive">
          <ProblemText {...problem} />
        </p>
      )}
      {status === "cut_off" && !startsAgain && props.isLatest && (
        <ActionButton
          className="mt-2"
          act={() => writeAgain({ reply: _id })}
          otherwise="The reply couldn't be started. Try again."
        >
          Write it again
        </ActionButton>
      )}
      {props.message.offer && <Offer reply={_id} {...props.message.offer} />}
      {role === "tutor" && (status === "complete" || status === "stopped") && (
        <ReportReply
          reply={_id}
          flagged={props.message.flagged}
          isLatest={props.isLatest}
          busy={props.busy}
          judgesNothing={props.message.judgesNothing === true}
        />
      )}
    </li>
  );
}
