import Link from "next/link";
import type { Infer } from "convex/values";
import type { problem } from "../../convex/schema";

/** Why there is no answer, what to do about it, and when that will change. */
export function ProblemText({ message, command, until, ofKey }: Infer<typeof problem>) {
  return (
    <>
      {message}
      {command && (
        <>
          {" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono wrap-anywhere text-foreground select-all">
            {command}
          </code>
        </>
      )}
      {until && ` It resets ${new Date(until).toLocaleString()}.`}
      {ofKey && (
        <>
          {" "}
          <Link href="/settings" className="underline">
            Open Models
          </Link>
        </>
      )}
    </>
  );
}
