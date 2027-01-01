"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { NearLimit } from "@/components/access";
import { AddedPhotos } from "@/components/added-photos";
import { PhotoPicker } from "@/components/photo-picker";
import { Button } from "@/components/ui/button";
import { forgetDraft, keepDraft, keptDraft } from "@/lib/draft";
import { messageOf } from "@/lib/message-of";
import { useTouch } from "@/lib/phone";

/**
 * Keeps what the Learner wrote until it is safely sent. While a reply is being
 * written, which is when there is an `onStop`, Stop takes the place of Send.
 */
export function MessageBox(props: {
  /** Its models read the photos. */
  project: Id<"projects">;
  onSend: (text: string, photos: Id<"unsentPhotos">[]) => Promise<unknown>;
  onStop?: () => Promise<unknown>;
  /** What stands above it. */
  children?: ReactNode;
}) {
  const isTouch = useTouch();
  const path = usePathname();
  const [kept] = useState(() => keptDraft(path));
  const [text, setText] = useState(kept.text);
  const [photos, setPhotos] = useState(kept.photos);
  const [isAdding, setIsAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  // What they typed, then what each photo says.
  const whole = [text.trim(), ...photos.map(({ read }) => textOf(read?.lines ?? []))].filter(Boolean).join("\n\n");
  const readPhotos = photos.flatMap(({ read }) => read?.photo ?? []);
  const blocked = props.onStop !== undefined || sending || isAdding || whole === "" || readPhotos.length < photos.length;

  // A page that the phone drops doesn't get to the second, so only then is the draft still there.
  useEffect(() => {
    forgetDraft(path);
    return () => forgetDraft(path);
  }, [path]);

  async function send(event: SyntheticEvent) {
    event.preventDefault();
    if (blocked) return;
    setSending(true);
    setProblem(undefined);
    try {
      await props.onSend(whole, readPhotos);
      setText("");
      setPhotos([]);
      forgetDraft(path);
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
        <NearLimit />
        {props.children && <div className="mb-2 flex min-h-8 flex-wrap items-center gap-2">{props.children}</div>}
        <AddedPhotos project={props.project} photos={photos} onChange={setPhotos} disabled={sending} />
        {problem && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {problem}
          </p>
        )}
        <div className="flex items-end gap-2">
          <PhotoPicker
            photos={photos}
            onChange={setPhotos}
            onOpen={() => keepDraft(path, { text, photos })}
            onDone={() => forgetDraft(path)}
            isAdding={isAdding}
            onAdding={setIsAdding}
            onProblem={setProblem}
            disabled={sending}
          />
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

/** The checked lines of a photo, without those that were emptied. */
function textOf(lines: string[]) {
  return lines
    .flatMap((line) => line.split("\n"))
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}
