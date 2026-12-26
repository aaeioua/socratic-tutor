"use client";

import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { messageOf } from "@/lib/message-of";

type Measures = FunctionReturnType<typeof api.measures.get>;

const MEASURES: { of: keyof Measures; name: string; means: string }[] = [
  {
    of: "passedAfterExplanation",
    name: "Next question passed after a full explanation",
    means:
      "Once the tutor has explained a Part in full, how often you answer the next question on it right without a hint. If that is rare, the explanations don't help enough.",
  },
  {
    of: "justTellMe",
    name: "Questions ended with “Just tell me”",
    means:
      "How often you asked for the answer, by the button or in your own words. If that is often, the questions may be too hard, or not worth your time.",
  },
  {
    of: "limitReached",
    name: "Questions that reached the explanation limit",
    means:
      "How often so many replies to a question failed that the tutor stopped asking and explained in full. If that is often, the hints don't help enough.",
  },
  {
    of: "withdrawn",
    name: "Results withdrawn",
    means: "How many results the tutor took back, because it agreed that it had misjudged your answer. If there are many, it judges badly.",
  },
];

/** The measures of the tutoring, counted once each time the page opens. */
export function HowItsGoing() {
  const count = useAction(api.measures.get);
  const [measures, setMeasures] = useState<Measures>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    count().then(setMeasures, (error: unknown) =>
      setProblem(messageOf(error, "The app couldn't count this. Reload the page to try again.")),
    );
  }, [count]);

  return (
    <>
      <p className="text-muted-foreground">
        Counted over all your Projects. It stays on this install, and changes nothing by itself.
      </p>
      {problem && (
        <p role="alert" className="mt-6 text-destructive">
          {problem}
        </p>
      )}
      {!measures && !problem && (
        <p role="status" className="mt-6 text-muted-foreground">
          Counting…
        </p>
      )}
      {measures && (
        <>
          <dl className="mt-6 divide-y border-y">
            {MEASURES.map(({ of, name, means }) => (
              <div key={of} className="py-5">
                <dt className="font-semibold">{name}</dt>
                <dd className="mt-1">
                  <Share {...measures[of]} />
                  <p className="mt-1 text-sm text-muted-foreground">{means}</p>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-sm text-muted-foreground">
            The first three count from the version of the app that brought this page, because older ones didn&apos;t
            record enough. The second and third are out of all questions that ended, not those you left open. The last one
            covers all your answers.
          </p>
        </>
      )}
    </>
  );
}

function Share({ count, of }: Measures[keyof Measures]) {
  if (of === 0) return <p className="text-muted-foreground">Nothing to count yet</p>;
  return (
    <p className="text-2xl font-semibold tabular-nums">
      {count} of {of}
    </p>
  );
}
