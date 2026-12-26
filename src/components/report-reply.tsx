"use client";

import { useConvex, useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { Flag } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";
import { exportReply } from "@/lib/export-replies";

type Reason = FunctionArgs<typeof api.flags.flag>["reason"];

const REASONS: [Reason, string][] = [
  ["judged_wrongly", "Judged me wrongly"],
  ["wrong_or_badly_cited", "Wrong or badly cited"],
  ["not_helpful", "Not helpful"],
];
const SOMETHING_WRONG = "Something's wrong with this reply";

/** Under a reply: lets the Learner say what is wrong with it, and shows what they said. */
export function ReportReply(props: {
  reply: Id<"messages">;
  flagged?: Reason[];
  isLatest: boolean;
  /** A reply is being written, so the tutor can't be asked to check again yet. */
  busy: boolean;
  /** It answers no message of the Learner's. */
  judgesNothing: boolean;
}) {
  const { reply, flagged = [], isLatest, busy, judgesNothing } = props;
  const flag = useMutation(api.flags.flag);
  const [isOpen, setIsOpen] = useState(false);
  const left = REASONS.filter(([reason]) => !flagged.includes(reason) && !(judgesNothing && reason === "judged_wrongly"));

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {flagged.length > 0 && <Reported reply={reply} flagged={flagged} />}
      {isOpen ? (
        <div role="group" aria-label="What is wrong with it?" className="flex flex-wrap items-center gap-2">
          {left.map(([reason, name]) => (
            <ActionButton
              key={reason}
              act={async () => {
                await flag({ reply, reason });
                setIsOpen(false);
              }}
              otherwise="That couldn't be saved. Try again."
              disabled={reason === "judged_wrongly" && busy}
            >
              {name}
            </ActionButton>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setIsOpen(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        left.length > 0 &&
        (isLatest && flagged.length === 0 ? (
          <button type="button" className="rounded-md hover:underline thumb:min-h-11" onClick={() => setIsOpen(true)}>
            {SOMETHING_WRONG}
          </button>
        ) : (
          <Button variant="ghost" size="icon-xs" aria-label={SOMETHING_WRONG} title={SOMETHING_WRONG} onClick={() => setIsOpen(true)}>
            <Flag />
          </Button>
        ))
      )}
    </div>
  );
}

function Reported({ reply, flagged }: { reply: Id<"messages">; flagged: Reason[] }) {
  const convex = useConvex();
  const names = REASONS.filter(([reason]) => flagged.includes(reason)).map(([, name]) => name.toLowerCase());

  return (
    <>
      <p className="w-full">You reported: {names.join(", ")}. This is kept in the app and sent nowhere.</p>
      <ActionButton act={() => exportReply(convex, reply)} otherwise="The file couldn't be made. Try again.">
        Export
      </ActionButton>
      <p>The file may quote your book.</p>
    </>
  );
}
