"use client";

import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";

/** Does one thing, once a press, and says so if it is refused. */
export function ActionButton(props: {
  act: () => Promise<unknown>;
  otherwise: string;
  /** Says more than the words on it, for those who can't see what it stands beside. */
  label?: string;
  disabled?: boolean;
  className?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  children: ReactNode;
}) {
  const [acting, setActing] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function press() {
    setActing(true);
    setProblem(undefined);
    try {
      await props.act();
    } catch (error) {
      setProblem(messageOf(error, props.otherwise));
    } finally {
      setActing(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant={props.variant ?? "outline"}
        size={props.size ?? "sm"}
        aria-label={props.label}
        className={props.className}
        disabled={props.disabled || acting}
        onClick={() => void press()}
      >
        {props.children}
      </Button>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </>
  );
}
