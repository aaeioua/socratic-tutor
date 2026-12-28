"use client";

import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { ENOUGH_PASSED, ENOUGH_REVIEWS, FIRST_GAP } from "../../convex/reviewDates";
import { counted } from "@/lib/counted";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";
import { cn } from "@/lib/utils";

type Measures = FunctionReturnType<typeof api.measures.get>;

type Fit = FunctionReturnType<typeof api.fitting.state>;

type Count = { count: number; of: number };

const VERDICTS: Record<Measures["firstReviews"]["verdict"], string> = {
  too_early: `It is too early to tell. That takes ${ENOUGH_REVIEWS} first Reviews.`,
  too_few: `That is under ${ENOUGH_PASSED * 100}%, so mastery may be too easy, or the first gap of ${FIRST_GAP} days too long.`,
  enough: `Under ${ENOUGH_PASSED * 100}% would suggest that mastery is too easy, or the first gap of ${FIRST_GAP} days too long.`,
};

const MEASURES: { of: Exclude<keyof Measures, "firstReviews" | "laterReviews">; name: string; means: string }[] = [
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
  const stateOfFit = useAction(api.fitting.state);
  const [found, setFound] = useState<{ measures: Measures; fit: Fit }>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    nothingToLose(Promise.all([count(), stateOfFit()])).then(([measures, fit]) => setFound({ measures, fit }), (error: unknown) =>
      setProblem(messageOf(error, "The app couldn't count this. Reload the page to try again.")),
    );
  }, [count, stateOfFit]);
  const { measures, fit } = found ?? {};

  return (
    <>
      <p className="text-muted-foreground">
        Counted over all your Projects. It stays on this install. Of all this, only the fit of the estimate
        changes anything by itself.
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
      {measures && fit && (
        <>
          <section aria-labelledby="first-reviews" className="mt-8">
            <h2 id="first-reviews" className="font-semibold">
              First Reviews passed
            </h2>
            <Share {...measures.firstReviews} isLeading />
            <p className="mt-2">{VERDICTS[measures.firstReviews.verdict]}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              How often you still knew a Part of a mastered Concept when it was first Due, about {FIRST_GAP} days after you passed
              it. It is the best sign of whether mastered means mastered.
            </p>
          </section>
          <section aria-labelledby="later-reviews" className="mt-8">
            <h2 id="later-reviews" className="font-semibold">
              Later Reviews passed
            </h2>
            <dl className="mt-2 grid grid-cols-3 gap-4">
              {measures.laterReviews.map(({ gap, ...share }) => (
                <div key={gap}>
                  <dt className="text-sm text-muted-foreground">After {gap} days</dt>
                  <dd className="mt-1">
                    <Share {...share} />
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-sm text-muted-foreground">
              Each pass when a Part is Due makes the time to its next Review longer, up to 180 days. After “I know this”, the first one
              comes after 90 days.
            </p>
          </section>
          <dl className="mt-8 divide-y border-y">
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
          <FitOfEstimate {...fit} />
          <p className="mt-6 text-sm text-muted-foreground">
            Every pass or miss on a Part that was Due counts here as a Review, also in ordinary tutoring. Those{" "}
            {FIRST_GAP} days after a miss are left out. The figures on full explanations, “Just tell me” and the explanation limit only count from the version of
            the app that began to record them. The last two of these are out of all questions that ended, not those you
            left open.
          </p>
        </>
      )}
    </>
  );
}

/** Whether the estimate goes by the Learner's own answers yet. */
function FitOfEstimate(fit: Fit) {
  return (
    <section aria-labelledby="fit" className="mt-8">
      <h2 id="fit" className="font-semibold">
        Fit of the estimate
      </h2>
      <p className="mt-2">
        {"needs" in fit
          ? `Not fitted yet. It needs a counted answer on ${counted(fit.needs, "more Concept")}.`
          : `Fitted to ${counted(fit.answers, "counted answer")} on ${new Date(fit.at).toLocaleDateString("en-GB", { dateStyle: "medium" })}.`}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        The estimate of whether you understand a Concept allows for what you knew before, for learning, for lucky guesses
        and for slips. From time to time, the app works out from your answers how likely each of these is for you. That
        changes only what later answers do. Left out are answers after a Concept was first mastered, merged or split, and
        Concepts that you corrected.
      </p>
    </section>
  );
}

function Share({ count, of, isLeading = false }: Count & { isLeading?: boolean }) {
  if (of === 0) return <p className="text-muted-foreground">Nothing to count yet</p>;
  return (
    <p className={cn("font-semibold tabular-nums", isLeading ? "text-5xl" : "text-2xl")}>
      {count} of {of}
    </p>
  );
}
