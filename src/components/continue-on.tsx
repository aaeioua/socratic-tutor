"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Problem } from "../../convex/model";
import { ActionButton } from "@/components/action-button";
import { WHAT_TRAINING_MEANS } from "@/components/free-training";
import { nameWithPlace, plainName } from "@/lib/model-name";
import { nothingToLose } from "@/lib/unsaved";
import { useOpenProject } from "@/lib/use-open-project";

type Others = FunctionReturnType<typeof api.continuing.alternatives>;
type Change = FunctionReturnType<typeof api.continuing.changes>[number];
type Job = Change["job"];

// A model's name can be longer than a message is wide.
const MAY_WRAP = "h-auto min-h-8 thumb:h-auto thumb:min-h-11 max-w-full py-1 text-left whitespace-normal wrap-anywhere";

/**
 * Beside what waits because a model can't answer: a button for each other model that can go on with it. `problem` is why it
 * waits. With a message, that is sent too.
 */
export function ContinueOn(props: { job: Job; problem: Problem; mustReadImages?: boolean; waiting?: { message: Id<"messages">; text: string }; disabled?: boolean }) {
  const { job, problem, mustReadImages, waiting, disabled } = props;
  const reason = `${problem.message} ${problem.until}`;
  const { id: project } = useParams<{ id: Id<"projects"> }>();
  const look = useAction(api.continuing.alternatives);
  const goOn = useAction(api.continuing.goOn);
  const answer = useMutation(api.freeTraining.answer);
  const [found, setFound] = useState<{ reason: string; others: Others }>();
  // The free models that the Learner has to be asked about first, and the one that they pressed.
  const [asked, setAsked] = useState<{ other: Others[number]; models: string[] }>();

  useEffect(() => {
    let isOver = false;
    // Without an answer there are no buttons, and the reason still says what else to do.
    nothingToLose(look({ project, job, mustReadImages })).then(
      (others) => {
        if (!isOver) setFound({ reason, others });
      },
      () => undefined,
    );
    return () => {
      isOver = true;
    };
  }, [look, project, job, mustReadImages, reason]);

  async function press(other: Others[number]) {
    const { provider, model } = other;
    const { asks } = await goOn({ project, job, provider, model, waiting });
    setAsked(asks.length > 0 ? { other, models: asks } : undefined);
  }

  const [model] = asked?.models ?? [];
  if (asked && model) {
    const say = async (mayTrain: boolean) => {
      await answer({ model, mayTrain });
      const models = asked.models.slice(1);
      setAsked({ ...asked, models });
      if (models.length === 0) await press(asked.other);
    };
    return (
      <div role="status" className="w-full text-sm">
        <p>
          <span className="font-medium wrap-anywhere">{plainName(model)}</span> is free because the company that runs it may train on what it is
          sent. {WHAT_TRAINING_MEANS} Nothing has been sent yet.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <ActionButton key={`${model} yes`} disabled={disabled} act={() => say(true)} otherwise="That didn't work. Try again.">
            Allow training
          </ActionButton>
          <ActionButton key={`${model} no`} disabled={disabled} act={() => say(false)} otherwise="That didn't work. Try again.">
            Don&apos;t use it
          </ActionButton>
        </div>
      </div>
    );
  }
  // Those for another reason say nothing about this one.
  const others = found?.reason === reason ? found.others : [];
  return others.map((other) => (
    <ActionButton key={nameWithPlace(other)} className={MAY_WRAP} disabled={disabled} act={() => press(other)} otherwise="That didn't work. Try again.">
      Continue on {nameWithPlace(other)}
      {other.costsMore && ", which costs money"}
    </ActionButton>
  ));
}

const NOW_DONE_BY: Record<Job, string> = { tutoring: "Tutoring", concept_map: "Building the concept map", reading: "Reading pages" };

/** On every page, which models were changed by a press on a button above, until the Learner has changed them back or is done with that. */
export function ContinuedOn() {
  const project = useOpenProject();
  const changes = useQuery(api.continuing.changes, project === undefined ? "skip" : { project: project?._id });
  return changes?.map((change) => <ChangedModel key={`${change.project} ${change.job}`} {...change} />);
}

function ChangedModel({ project, job, from, to }: Change) {
  const changeBack = useMutation(api.continuing.changeBack);
  const keep = useMutation(api.continuing.keep);
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
      <p>
        {NOW_DONE_BY[job]} now uses {nameWithPlace(to)}, {project ? "in this project" : "in every project without a model of its own"}.
      </p>
      <ActionButton className={MAY_WRAP} act={() => changeBack({ project, job })} otherwise="That couldn't be changed. Try again.">
        Change back to {nameWithPlace(from)}
      </ActionButton>
      <ActionButton label={`Keep ${nameWithPlace(to)}`} act={() => keep({ project, job })} otherwise="That didn't work. Try again.">
        Keep it
      </ActionButton>
    </div>
  );
}
