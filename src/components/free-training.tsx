"use client";

import { useMutation, useQuery } from "convex/react";
import { useId } from "react";
import { api } from "../../convex/_generated/api";
import { ActionButton } from "@/components/action-button";
import { plainName as plain } from "@/lib/model-name";

export const WHAT_TRAINING_MEANS =
  "Your messages and answers, photos of your work, and the pages of your sources could be stored, read by people there, and become part of later models. That can't be taken back.";

/** Asks whether the free models that were chosen may train on what the Learner sends, where a model wants to. Each answer can be changed. */
export function FreeTraining() {
  const id = useId();
  const answer = useMutation(api.freeTraining.answer);
  const models = useQuery(api.freeTraining.get) ?? [];
  if (models.length === 0) return null;
  const wanting = models.filter(({ training }) => training && training !== "forbidden");
  const unknown = models.filter(({ training }) => !training);
  const forbidden = models.filter(({ training }) => training === "forbidden");

  return (
    <section aria-labelledby={id} className="mt-8 rounded-md border p-4 text-sm">
      <h2 id={id} className="text-base font-semibold">
        Training by free models
      </h2>
      {wanting.length > 0 && (
        <>
          <p className="mt-1">
            These models are free because the companies that run them may train on what they are sent. {WHAT_TRAINING_MEANS}
          </p>
          <p className="mt-2">Nothing of yours is sent to a model below until you allow it. If you don&apos;t, the app doesn&apos;t use it.</p>
          <ul className="mt-3 space-y-3">
            {wanting.map(({ model, training }) => (
              <li key={model} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 wrap-anywhere max-sm:w-full">
                  <span className="font-medium">{plain(model)}</span>
                  {training === "allowed" && ": may train"}
                  {training === "refused" && ": not used"}
                </span>
                {training !== "allowed" && (
                  <ActionButton
                    label={`Allow ${plain(model)} to train`}
                    act={() => answer({ model, mayTrain: true })}
                    otherwise="That couldn't be saved. Try again."
                  >
                    Allow training
                  </ActionButton>
                )}
                {training !== "refused" && (
                  <ActionButton
                    label={`Don't use ${plain(model)}`}
                    act={() => answer({ model, mayTrain: false })}
                    otherwise="That couldn't be saved. Try again."
                  >
                    Don&apos;t use it
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {forbidden.length > 0 && <p className="mt-3 wrap-anywhere">Not allowed to train, which they accept: {namesOf(forbidden)}.</p>}
      {unknown.length > 0 && (
        <p role="status" className="mt-3 wrap-anywhere text-muted-foreground">
          Not known yet: {namesOf(unknown)}. Before the app uses one of these, it finds out whether it trains, and asks you if so.
        </p>
      )}
    </section>
  );
}

const namesOf = (models: { model: string }[]) => models.map(({ model }) => plain(model)).join(", ");
