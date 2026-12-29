import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Where the Learner writes what they want to learn. */
export function GoalBox({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      rows={3}
      placeholder="For example: enough measure theory to follow a probability course. I know real analysis."
      className={cn(
        "field-sizing-content max-h-[40vh] min-h-24 w-full resize-none rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
