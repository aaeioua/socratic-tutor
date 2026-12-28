"use client";

import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogButtons,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

/** Says what something will do, and does it once the Learner confirms. */
export function AskDialog(props: {
  isOpen: boolean;
  /** If this fails, the dialog says why. */
  onOpenChange: (isOpen: boolean) => Promise<void> | void;
  /** The button that opens it, unless something else does. */
  trigger?: ReactNode;
  title: string;
  confirm: string;
  isReady: boolean;
  act: () => Promise<unknown>;
  onCloseAutoFocus?: ComponentProps<typeof AlertDialogContent>["onCloseAutoFocus"];
  children: ReactNode;
  /** What the Learner can choose about it. */
  options?: ReactNode;
}) {
  const { isOpen, onOpenChange, trigger, title, confirm, isReady, act, onCloseAutoFocus, children, options } = props;
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function attempt(what: () => Promise<unknown> | void) {
    setProblem(undefined);
    try {
      await what();
      return true;
    } catch (error) {
      setProblem(messageOf(error, "That didn't work. Try again."));
      return false;
    }
  }

  const show = (isOpen: boolean) => void attempt(() => onOpenChange(isOpen));

  async function press() {
    setSending(true);
    if (await attempt(act)) show(false);
    setSending(false);
  }

  return (
    <AlertDialog open={isOpen} onOpenChange={show}>
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent onClose={() => show(false)} onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="mt-3 space-y-2">{children}</div>
        </AlertDialogDescription>
        {options}
        {problem && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {problem}
          </p>
        )}
        <AlertDialogButtons>
          <AlertDialogCancel asChild>
            <Button variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <Button disabled={!isReady || sending} onClick={() => void press()}>
            {confirm}
          </Button>
        </AlertDialogButtons>
      </AlertDialogContent>
    </AlertDialog>
  );
}
