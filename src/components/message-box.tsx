"use client";

import { type KeyboardEvent, type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

/** Keeps what the Learner wrote until it is safely sent. */
export function MessageBox(props: { busy?: boolean; onSend: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const blocked = props.busy || sending || text.trim() === "";

  async function send(event: SyntheticEvent) {
    event.preventDefault();
    if (blocked) return;
    setSending(true);
    setProblem(undefined);
    try {
      await props.onSend(text);
      setText("");
    } catch (error) {
      setProblem(messageOf(error, "Your message couldn't be sent. Try again."));
    } finally {
      setSending(false);
    }
  }

  function sendOnEnter(event: KeyboardEvent) {
    // While a word is being composed, for example in Japanese, Enter only accepts it.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) void send(event);
  }

  return (
    <form onSubmit={(event) => void send(event)} className="border-t px-4 py-3">
      <div className="mx-auto max-w-2xl">
        {problem && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {problem}
          </p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            autoFocus
            rows={2}
            aria-label="Your message"
            placeholder="Write a message. Shift and Enter start a new line."
            value={text}
            readOnly={sending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={sendOnEnter}
            className="field-sizing-content max-h-60 min-h-16 flex-1 resize-none rounded-md border border-input px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <Button type="submit" disabled={blocked}>
            Send
          </Button>
        </div>
      </div>
    </form>
  );
}
