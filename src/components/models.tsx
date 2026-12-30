"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { messageOf } from "@/lib/message-of";
import { modelName } from "@/lib/model-name";
import { nothingToLose } from "@/lib/unsaved";

type InUse = FunctionReturnType<typeof api.modelSettings.get>;
type Job = keyof InUse;
type Offered = FunctionReturnType<typeof api.modelSettings.offered>;
type Level = Offered[number]["levels"][number];

const LEVELS: Record<Level, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/** Stands for the model's own default. */
const OWN = "own";

const JOBS: { job: Job; title: string; about: (inUse: InUse) => string }[] = [
  {
    job: "tutoring",
    title: "Tutoring",
    about: ({ tutoring, reading }) =>
      tutoring.readsImages
        ? "Replies, judging your answers, reading photos of your work, and reading a page again if you pick this model for it. Photos and pages are always read at high effort if the model has it, whatever you set here."
        : `Replies and judging your answers. This model can't read images, so ${modelName(reading.model)} reads photos of your work.`,
  },
  {
    job: "concept_map",
    title: "Building the concept map",
    about: () => "Finding the chapters of a source and the concepts in them, drafting a map for a goal, and adding a concept from a thread.",
  },
  {
    job: "reading",
    title: "Reading pages",
    about: () => "Reading pages with maths, tables or figures from a picture of the page. Only models that can read images are listed.",
  },
];

/** The model and effort of each job, for every Project. Each is saved when it is changed. */
export function Models() {
  const inUse = useQuery(api.modelSettings.get);
  const look = useAction(api.modelSettings.offered);
  const [offered, setOffered] = useState<Offered>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    nothingToLose(look()).then(setOffered, (error: unknown) =>
      setProblem(messageOf(error, "The app couldn't get the list of models. Reload the page to try again.")),
    );
  }, [look]);

  if (offered?.length === 0) {
    return <p className="text-muted-foreground">Claude Code isn&apos;t part of this install, so there are no models to choose from.</p>;
  }
  return (
    <>
      <p className="text-muted-foreground">
        Which Claude model does each job, in every project. More effort takes longer and uses more of your Claude allowance. A change holds
        from your next message, in every thread, and for work that hasn&apos;t begun.
      </p>
      {problem && (
        <p role="alert" className="mt-6 text-destructive">
          {problem}
        </p>
      )}
      {!inUse || (!offered && !problem) ? (
        !problem && (
          <p role="status" className="mt-6 text-muted-foreground">
            Looking which models there are…
          </p>
        )
      ) : (
        JOBS.map((one) => <OneJob key={one.job} {...one} inUse={inUse} offered={offered ?? []} />)
      )}
    </>
  );
}

function OneJob({ job, title, about, inUse, offered }: (typeof JOBS)[number] & { inUse: InUse; offered: Offered }) {
  const id = useId();
  const now = inUse[job];
  const chooseModel = useAction(api.modelSettings.chooseModel);
  const chooseEffort = useMutation(api.modelSettings.chooseEffort).withOptimisticUpdate((store, { job, effort }) => {
    const before = store.getQuery(api.modelSettings.get);
    if (before) store.setQuery(api.modelSettings.get, {}, { ...before, [job]: { ...before[job], effort } });
  });
  // The model just chosen, until the one that it takes the place of is gone.
  const [picked, setPicked] = useState<{ model: string; inPlaceOf: string }>();
  // One after the other, so that the last one chosen is the one that stays.
  const saving = useRef(Promise.resolve());
  const [problem, setProblem] = useState<string>();
  const isChanging = picked !== undefined && picked.inPlaceOf === now.model && picked.model !== now.model;
  const model = isChanging ? picked.model : now.model;

  const names = offered.filter(({ readsImages }) => job !== "reading" || readsImages).map((one) => one.model);
  // One that was chosen before an update may not be listed any more.
  const models = names.includes(model) ? names : [model, ...names];

  function save(change: () => Promise<unknown>) {
    setProblem(undefined);
    saving.current = saving.current.then(change).then(
      () => undefined,
      (error: unknown) => {
        setPicked(undefined);
        setProblem(messageOf(error, "That couldn't be changed. Try again."));
      },
    );
  }

  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{about(inUse)}</p>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <Select
          label="Model"
          job={title}
          value={model}
          onChoose={(model) => {
            setPicked({ model, inPlaceOf: now.model });
            save(() => chooseModel({ job, model }));
          }}
        >
          {models.map((model) => (
            <option key={model} value={model}>
              {modelName(model)}
            </option>
          ))}
        </Select>
        {now.levels.length > 0 && (
          <Select
            label="Effort"
            job={title}
            value={now.effort ?? OWN}
            // Its levels are those of the model before.
            isDisabled={isChanging}
            onChoose={(value) => {
              const effort = now.levels.find((level) => level === value);
              if (effort) save(() => chooseEffort({ job, effort }));
            }}
          >
            {!now.effort && <option value={OWN}>The model&apos;s own</option>}
            {now.levels.map((level) => (
              <option key={level} value={level}>
                {LEVELS[level]}
              </option>
            ))}
          </Select>
        )}
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
    </section>
  );
}

function Select(props: { label: string; job: string; value: string; isDisabled?: boolean; onChoose: (value: string) => void; children: ReactNode }) {
  const { label, job, value, isDisabled, onChoose, children } = props;
  return (
    <label className="block min-w-0 text-sm font-medium">
      {label}
      <select
        aria-label={`${label} for ${job.charAt(0).toLowerCase()}${job.slice(1)}`}
        value={value}
        disabled={isDisabled}
        onChange={({ target }) => onChoose(target.value)}
        className="mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 thumb:h-11"
      >
        {children}
      </select>
    </label>
  );
}
