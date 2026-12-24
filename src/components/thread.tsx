"use client";

import { useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { memo } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Markdown } from "@/components/markdown";
import { MessageBox } from "@/components/message-box";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Few, because all of these are sent again each time a reply grows.
const SHOWN_AT_FIRST = 20;

type Message = FunctionReturnType<typeof api.messages.list>["page"][number];

export function Thread({ id }: { id: Id<"threads"> }) {
  const send = useMutation(api.messages.send);
  const { results, status, loadMore } = usePaginatedQuery(
    api.messages.list,
    { thread: id },
    { initialNumItems: SHOWN_AT_FIRST },
  );
  const writing = results[0]?.status === "writing";

  return (
    <>
      {/* Reversed, so that it opens at the end and stays there as a reply grows. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto mb-auto w-full max-w-2xl px-4 py-6">
          {status === "CanLoadMore" && (
            <Button variant="outline" className="mb-6" onClick={() => loadMore(50)}>
              Show earlier messages
            </Button>
          )}
          <ol aria-label="Messages" className="space-y-6">
            {results.toReversed().map((message) => (
              <MessageItem key={message._id} {...message} />
            ))}
          </ol>
          <p role="status" className="mt-2 h-5 text-sm text-muted-foreground">
            {writing && "The tutor is writing…"}
          </p>
        </div>
      </div>
      <MessageBox busy={writing} onSend={(text) => send({ thread: id, text })} />
    </>
  );
}

// Memoised by its text, so that a growing reply doesn't typeset the others again.
const MessageText = memo(Markdown);

function MessageItem({ role, shown, problem }: Message) {
  return (
    <li
      aria-label={role === "learner" ? "You" : "Tutor"}
      className={cn(role === "learner" && "ml-auto w-fit max-w-[85%] rounded-lg bg-accent px-4 py-2")}
    >
      <MessageText text={shown} />
      {problem && (
        <p className="mt-2 text-sm text-destructive">
          {role === "learner" && "Not answered. "}
          {problem.message}
          {problem.until && ` It returns ${new Date(problem.until).toLocaleString()}.`}
        </p>
      )}
    </li>
  );
}
