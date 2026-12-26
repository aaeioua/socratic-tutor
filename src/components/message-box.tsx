"use client";

import { useState } from "react";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { useTouch } from "@/lib/phone";

/**
 * Keeps what the Learner wrote until it is safely sent. While a reply is being
 * written, which is when there is an `onStop`, Stop takes the place of Send.
 */
export function MessageBox(props: {
  onSend: (text: string) => Promise<unknown>;
  onStop?: () => Promise<unknown>;
  /** What stands above it. */
  children?: ReactNode;
}) {
  const isTouch = useTouch();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const blocked = props.onStop !== undefined || sending || text.trim() === "";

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

  async function stop() {
    setProblem(undefined);
    try {
      await props.onStop?.();
    } catch (error) {
      setProblem(messageOf(error, "The reply couldn't be stopped. Try again."));
    }
  }

  function sendOnEnter(event: KeyboardEvent) {
    // On a touch keyboard, Enter is the only way to a new line.
    if (isTouch) return;
    // While a word is being composed, for example in Japanese, Enter only accepts it.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) void send(event);
  }

  return (
    <form onSubmit={(event) => void send(event)} className="border-t px-4 py-3">
      <div className="mx-auto max-w-2xl">
        {props.children && <div className="mb-2 flex min-h-8 flex-wrap items-center gap-2">{props.children}</div>}
        {problem && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {problem}
          </p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            // On a touch screen it would bring up the keyboard, over what there is to read.
            autoFocus={!isTouch}
            rows={2}
            aria-label="Your message"
            placeholder={isTouch ? "Write a message." : "Write a message. Shift and Enter start a new line."}
            value={text}
            readOnly={sending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={sendOnEnter}
            className="field-sizing-content max-h-60 min-h-16 flex-1 resize-none rounded-md border border-input px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          {props.onStop ? (
            // Keys of their own, so that a second press on Send can't land on Stop.
            <Button key="stop" type="button" variant="outline" onClick={() => void stop()}>
              Stop
            </Button>
          ) : (
            <Button key="send" type="submit" disabled={blocked}>
              Send
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
