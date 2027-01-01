"use client";

import { useMutation, useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sure } from "../../convex/checks";
import { ActionButton } from "@/components/action-button";
import { WorkOnThis } from "@/components/next-step";
import type { Message } from "@/components/own-message";
import { ProblemText } from "@/components/problem";
import { startsOnClaude, withCost } from "@/lib/estimate-words";

type Shown = NonNullable<Message["offer"]>;

/** Under a reply to something that isn't on the map: a line that offers to add it or start its Chapter, or what came of that. */
export function Offer({ reply, ...offer }: { reply: Id<"messages"> } & Shown) {
  return (
    <div role="status" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <OfferLine reply={reply} {...offer} />
    </div>
  );
}

function OfferLine({ reply, state, idea, problem, chapter, concept }: { reply: Id<"messages"> } & Shown) {
  const { id: project } = useParams<{ id: string }>();
  const router = useRouter();
  const accept = useMutation(api.offers.accept);
  const undo = useMutation(api.offers.undo);
  const start = useMutation(api.chapters.start);
  const bringBack = useMutation(api.conceptEdits.bringBack);
  const estimate = useQuery(api.estimates.start, state === "start" && chapter ? { chapter: chapter._id } : "skip");
  const open = async (chapter: Id<"chapters">) => router.push(`/projects/${project}/threads/${await start({ chapter })}`);

  switch (state) {
    case "add":
      return (
        <>
          <p>
            {problem ? (
              <>
                <Name>{idea}</Name> couldn&apos;t be added to your map. <ProblemText {...problem} />
              </>
            ) : (
              <>
                <Name>{idea}</Name> isn&apos;t on your map.
              </>
            )}
          </p>
          <ActionButton label={`Add ${idea} to your map`} act={() => accept({ reply })} otherwise="It couldn't be added. Try again.">
            {problem ? "Try again" : "Add it"}
          </ActionButton>
          <No reply={reply} idea={idea} />
        </>
      );
    case "adding":
      return (
        <p>
          Adding <Name>{idea}</Name> to your map…
        </p>
      );
    case "start":
    case "started": {
      const { _id, title } = sure(chapter);
      const isStarted = state === "started";
      const onClaude = estimate && startsOnClaude([estimate]);
      return (
        <>
          <p>
            <Name>{idea}</Name> is in the chapter <Name>{title}</Name>, which you {isStarted ? "have started" : "haven't started"}.
            {onClaude && ` ${onClaude}`}
          </p>
          <ActionButton
            label={isStarted ? `Open the thread on ${title}` : withCost(`Start ${title}`, estimate)}
            act={() => open(_id)}
            otherwise="The chapter couldn't be started. Try again."
          >
            {isStarted ? "Open" : withCost("Start it", estimate)}
          </ActionButton>
          {!isStarted && <No reply={reply} idea={idea} />}
        </>
      );
    }
    case "added": {
      const { _id, name } = sure(concept);
      return (
        <>
          <p>
            <Name>{name}</Name> was added to your map.
          </p>
          <WorkOnThis concept={_id} className="" />
          <ActionButton label={`Undo adding ${name}`} act={() => undo({ reply })} otherwise="That couldn't be undone. Try again.">
            Undo
          </ActionButton>
        </>
      );
    }
    case "on_map": {
      const { _id, name } = sure(concept);
      return (
        <>
          <p>
            This is on your map already, as <Name>{name}</Name>.
          </p>
          <WorkOnThis concept={_id} className="" />
        </>
      );
    }
    case "deleted": {
      const { _id, name } = sure(concept);
      return (
        <>
          <p>
            You have deleted the concept for this, <Name>{name}</Name>.
          </p>
          <ActionButton label={`Bring back ${name}`} act={() => bringBack({ concept: _id })} otherwise="It couldn't be brought back. Try again.">
            Bring it back
          </ActionButton>
        </>
      );
    }
  }
}

function No({ reply, idea }: { reply: Id<"messages">; idea: string }) {
  const decline = useMutation(api.offers.decline);
  return (
    <ActionButton label={`No, leave out ${idea}`} act={() => decline({ reply })} otherwise="That didn't work. Try again.">
      No
    </ActionButton>
  );
}

function Name({ children }: { children: string }) {
  return <span className="font-medium text-foreground">{children}</span>;
}
