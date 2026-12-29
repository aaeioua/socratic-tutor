"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useParams, useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { cn } from "@/lib/utils";

type Shown = FunctionReturnType<typeof api.threads.get>;

/** At the end of a Thread: the Concept that the Learner chose for their next message, or one to begin with. */
export function NextStep({ thread, chosen, offer }: { thread: Id<"threads"> } & Pick<Shown, "chosen" | "offer">) {
  const workOn = useMutation(api.threads.workOn);
  const send = useMutation(api.messages.send);
  const concept = chosen ?? offer;
  if (!concept) return null;

  const { _id, name } = concept;
  return (
    <div role="status" className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-4">
      <p className="min-w-0 flex-1">
        {chosen ? "Your next message begins" : "You could begin with"} <span className="font-medium">{name}</span>.
      </p>
      <ActionButton
        label={`Begin ${name}`}
        act={async () => {
          await workOn({ concept: _id, thread });
          await send({ thread, text: `Let's begin with ${name}.` });
        }}
        otherwise="That couldn't be sent. Try again."
      >
        Begin
      </ActionButton>
    </div>
  );
}

/** Chooses a Concept for the open Thread, or for a new one if none is open or a Review is, which keeps to its own Concepts. */
export function WorkOnThis({ concept, className = "mt-4" }: { concept: Id<"concepts">; className?: string }) {
  const { id: project, thread: address } = useParams<{ id: Id<"projects">; thread?: string }>();
  const router = useRouter();
  const workOn = useMutation(api.threads.workOn);
  // This stays on the page when the open Thread is deleted, and that one can't be asked for any more.
  const threads = useQuery(api.threads.list, { project });
  const thread = threads?.find(({ _id }) => _id === address)?._id;
  const open = useQuery(api.threads.get, thread ? { thread } : "skip");
  if (!threads || (thread && !open)) return null;

  // A choice made since takes the place of the one being taught.
  const current = open?.review ? undefined : (open?.chosen ?? open?.concept);
  if (current?._id === concept) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        {open?.chosen ? "Your next message in this Thread begins it." : "This Thread is on it."}
      </p>
    );
  }
  return (
    <ActionButton
      className={className}
      act={async () => {
        const on = await workOn({ concept, thread });
        if (on !== thread) router.push(`/projects/${project}/threads/${on}`);
      }}
      otherwise="That didn't work. Try again."
    >
      Work on this
    </ActionButton>
  );
}
