"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Fragment, memo, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { JUST_TELL_ME } from "../../convex/policy";
import { ActionButton } from "@/components/action-button";
import { CitationsContext } from "@/components/citation";
import { Markdown } from "@/components/markdown";
import { MessageBox } from "@/components/message-box";
import { CurrentConcept, ResultLine } from "@/components/mastery";
import { NextStep } from "@/components/next-step";
import { ProblemText } from "@/components/problem";
import { ReportReply } from "@/components/report-reply";
import { StartedChapter } from "@/components/started-chapter";
import { Button } from "@/components/ui/button";
import { LeadChange, WhoLeads } from "@/components/who-leads";
import { cn } from "@/lib/utils";
import { sure } from "../../convex/checks";

// Few, because all of these are sent again each time a reply grows.
const SHOWN_AT_FIRST = 20;

type Message = FunctionReturnType<typeof api.messages.list>["page"][number];

export function Thread({ id }: { id: Id<"threads"> }) {
  const send = useMutation(api.messages.send);
  const stop = useMutation(api.messages.stop);
  const thread = useQuery(api.threads.get, { thread: id });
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
      {thread?.concept && <CurrentConcept {...thread.concept} />}
      {thread?.chapter && (
        <p className="shrink-0 truncate border-b px-4 py-2 text-sm font-medium">{thread.chapter}</p>
      )}
      {/* Reversed, so that it opens at the end and stays there as a reply grows. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto mb-auto w-full max-w-2xl px-4 py-6">
          {status === "CanLoadMore" && (
            <Button variant="outline" className="mb-6" onClick={() => loadMore(50)}>
              Show earlier messages
            </Button>
          )}
          <StartedChapter thread={id} />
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
                    <ResultLine {...message.result} />
                  </li>
                )}
                <MessageItem message={message} isLatest={message === latest} busy={unfinished} />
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
          <p role="status" className="mt-2 h-5 text-sm text-muted-foreground">
            {latest?.status === "writing" &&
              (latest.isLookingUp ? "Looking in your book…" : "The tutor is writing…")}
            {latest?.startsAgain && "The reply was cut off. A new one starts in a few seconds…"}
          </p>
        </div>
      </div>
      <MessageBox
        onSend={(text) => send({ thread: id, text })}
        onStop={unfinished ? () => stop({ thread: id }) : undefined}
      >
        {thread && <WhoLeads thread={id} lead={thread.lead} />}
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
  const { _id, role, shown, status, problem, startsAgain, citations } = props.message;
  const writeAgain = useMutation(api.messages.writeAgain);

  return (
    <li
      aria-label={role === "learner" ? "You" : "Tutor"}
      className={cn(role === "learner" && "ml-auto w-fit max-w-[85%] rounded-lg bg-accent px-4 py-2")}
    >
      {status === "waiting" ? (
        <WaitingMessage {...props.message} busy={props.busy} />
      ) : (
        <div className={cn(status === "cut_off" && "opacity-50")}>
          <CitationsContext value={citations}>
            <MessageText text={shown} />
          </CitationsContext>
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
      {role === "tutor" && (status === "complete" || status === "stopped") && (
        <ReportReply reply={_id} flagged={props.message.flagged} isLatest={props.isLatest} busy={props.busy} />
      )}
    </li>
  );
}

/** A message that got no reply. Nothing sends it again but the Learner. */
function WaitingMessage({ _id, shown, problem, busy }: Message & { busy: boolean }) {
  const sendAgain = useMutation(api.messages.sendAgain);
  // What it is being changed to, while the Learner edits it.
  const [draft, setDraft] = useState<string>();

  return (
    <>
      {draft === undefined ? (
        <MessageText text={shown} />
      ) : (
        <textarea
          autoFocus
          aria-label="Edit your message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="field-sizing-content max-h-60 min-h-16 w-lg max-w-full resize-none rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      )}
      <p className="mt-2 text-sm text-destructive">
        Not answered. {problem && <ProblemText {...problem} />}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton
          act={() => sendAgain({ message: _id, text: draft ?? shown })}
          otherwise="Your message couldn't be sent. Try again."
          disabled={busy || draft?.trim() === ""}
        >
          Send again
        </ActionButton>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDraft(draft === undefined ? shown : undefined)}
        >
          {draft === undefined ? "Edit" : "Cancel"}
        </Button>
      </div>
    </>
  );
}
