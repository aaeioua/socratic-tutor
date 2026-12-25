"use client";

import { useConvex, useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { Flag } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";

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
}) {
  const { reply, flagged = [], isLatest, busy } = props;
  const flag = useMutation(api.flags.flag);
  const [isOpen, setIsOpen] = useState(false);
  const left = REASONS.filter(([reason]) => !flagged.includes(reason));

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
          <button type="button" className="rounded-md hover:underline" onClick={() => setIsOpen(true)}>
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

  async function save() {
    const record = await convex.query(api.flags.exported, { reply });
    const day = new Date(record.repliedAt).toISOString().slice(0, 10);
    saveFile(`flagged-reply-${day}-${reply.slice(-6)}.json`, JSON.stringify(record, null, 2));
  }

  return (
    <>
      <p className="w-full">You reported: {names.join(", ")}. This is kept in the app and sent nowhere.</p>
      <ActionButton act={save} otherwise="The file couldn't be made. Try again.">
        Export
      </ActionButton>
      <p>The file may quote your book.</p>
    </>
  );
}

/** Has the browser save a text as a file. */
function saveFile(name: string, text: string) {
  const address = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Not at once, because the browser may not have begun to read it.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
