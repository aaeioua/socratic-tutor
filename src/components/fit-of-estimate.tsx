"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import { isWithin, limitsOf, VALUE_NAMES } from "../../convex/fit";
import { MASTERED_FROM, STARTING } from "../../convex/mastery";
import type { Values } from "../../convex/mastery";
import { ActionButton } from "@/components/action-button";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { counted } from "@/lib/counted";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";

type InUse = FunctionReturnType<typeof api.fitting.inUse>;

const VALUES: { name: keyof Values; means: string }[] = [
  { name: "prior", means: "How likely you are to understand a Concept before your first answer on it." },
  { name: "learn", means: "How likely you are to come to understand it from one counted answer to the next." },
  { name: "guess", means: "How likely you are to pass a question without understanding the Concept." },
  { name: "slip", means: "How likely you are to miss a question although you understand the Concept." },
];

/** What the estimate goes by: the Learner's own answers or not, the values used now, and those to start from. */
export function FitOfEstimate() {
  const inUse = useQuery(api.fitting.inUse);

  return (
    <section aria-labelledby="fit" className="mt-8">
      <h2 id="fit" className="font-semibold">
        Fit of the estimate
      </h2>
      {inUse ? (
        <>
          <State {...inUse} />
          <p className="mt-1 text-sm text-muted-foreground">
            The estimate of whether you understand a Concept allows for what you knew before, for learning, for lucky guesses
            and for slips. A fit goes by all your counted answers, but leaves out those after a Concept was first mastered,
            merged or split, and Concepts that you corrected.
          </p>
          <FittingSwitch isOn={inUse.isOn} />
          <UsedNow {...inUse} />
          <StartingValues {...inUse} />
        </>
      ) : (
        <Counting />
      )}
    </section>
  );
}

function Counting() {
  return (
    <p role="status" className="mt-2 text-muted-foreground">
      Counting…
    </p>
  );
}

/** Whether the estimate goes by the Learner's own answers yet. */
function State({ isOn, fit }: InUse) {
  if (!isOn) return <p className="mt-2">Fitting is off. New results go by the starting values.</p>;
  if (!fit) return <NotFitted />;
  const day = new Date(fit.at).toLocaleDateString("en-GB", { dateStyle: "medium" });
  return (
    <p className="mt-2">
      Fitted to {counted(fit.answers, "counted answer")} on {day}.
    </p>
  );
}

/** What the first fit waits for, counted when this comes onto the page. */
function NotFitted() {
  const stateOfFit = useAction(api.fitting.state);
  const [needs, setNeeds] = useState<number>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    nothingToLose(stateOfFit()).then((state) => setNeeds("needs" in state ? state.needs : 0), (error: unknown) =>
      setProblem(messageOf(error, "The app couldn't count your answers. Reload the page to try again.")),
    );
  }, [stateOfFit]);

  if (problem) {
    return (
      <p role="alert" className="mt-2 text-destructive">
        {problem}
      </p>
    );
  }
  if (needs === undefined) return <Counting />;
  return (
    <p className="mt-2">
      {needs === 0 ? "The app is fitting it to your answers now." : `Not fitted yet. It needs a counted answer on ${counted(needs, "more Concept")}.`}
    </p>
  );
}

function FittingSwitch({ isOn }: Pick<InUse, "isOn">) {
  const id = useId();
  const change = useMutation(api.fitting.change);
  const [problem, setProblem] = useState<string>();

  async function turn(isOn: boolean) {
    setProblem(undefined);
    try {
      await change({ isOn });
    } catch (error) {
      setProblem(messageOf(error, "That couldn't be changed. Try again."));
    }
  }

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-sm font-medium">
          Fit the estimate to my answers
        </label>
        <Switch id={id} aria-describedby={`${id}-about`} checked={isOn} onCheckedChange={(on) => void turn(on)} />
      </div>
      <p id={`${id}-about`} className="mt-2 text-sm text-muted-foreground">
        If on, the app works the values out from your answers, once ten Concepts have a counted answer and again after every 25 further
        ones. If off, new results go by your starting values.
      </p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The values that a new result goes by, with those of each model that has judged answers. */
function UsedNow({ starting, fit }: InUse) {
  const { prior, learn } = fit ?? starting;
  // Models judge differently, so each has its own of these two.
  const judges = fit
    ? [...fit.judges.map(({ model, ...own }) => ({ judge: model, ...own })), { judge: "any other model", guess: starting.guess, slip: starting.slip }]
    : [{ judge: undefined, guess: starting.guess, slip: starting.slip }];
  return (
    <div className="mt-6">
      <h3 className="text-sm font-medium">Values used now</h3>
      <dl className="mt-2 divide-y border-y text-sm">
        <Used name={VALUE_NAMES.prior} value={prior} />
        <Used name={VALUE_NAMES.learn} value={learn} />
        {judges.map(({ judge, guess, slip }) => (
          <div key={judge} className="divide-y">
            <Used name={VALUE_NAMES.guess} judge={judge} value={guess} />
            <Used name={VALUE_NAMES.slip} judge={judge} value={slip} />
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-muted-foreground">
        {fit && "Models judge differently, so each has its own lucky guess and slip. Another begins at the starting values. "}
        These values are only for an estimate. To be mastered, a Concept needs an estimate of {MASTERED_FROM * 100}% and also a pass on every
        Part.
      </p>
    </div>
  );
}

function Used({ name, judge, value }: { name: string; judge?: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0 wrap-anywhere">
        {name}
        {judge && <span className="text-muted-foreground">, judged by {judge}</span>}
      </dt>
      <dd className="tabular-nums">{Number((value * 100).toFixed(1))}%</dd>
    </div>
  );
}

/** A value as the Learner would write it in percent, with all its digits but without the errors of a float. */
const written = (value: number) => String(Number((value * 100).toPrecision(10)));

/** What the Learner wrote, some of them with a comma. */
const read = (text: string) => (text.trim() === "" ? Number.NaN : Number(text.replace(",", ".")) / 100);

function StartingValues({ isOn, starting }: InUse) {
  const id = useId();
  const change = useMutation(api.fitting.change);
  // What the Learner is changing them to, until that is saved.
  const [draft, setDraft] = useState<Partial<Record<keyof Values, string>>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [wasSaved, setWasSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const hasDraft = Object.keys(draft).length > 0;
  const areTheApps = VALUES.every(({ name }) => starting[name] === STARTING[name]);

  const valueOf = (name: keyof Values) => {
    const text = draft[name];
    return text === undefined ? starting[name] : read(text);
  };

  async function saveAs(values: Values) {
    setProblem(undefined);
    setIsSaving(true);
    try {
      await change({ starting: values });
      setDraft({});
      setWasSaved(true);
    } finally {
      setIsSaving(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!hasDraft || isSaving) return;
    try {
      await saveAs({ prior: valueOf("prior"), learn: valueOf("learn"), guess: valueOf("guess"), slip: valueOf("slip") });
    } catch (error) {
      setProblem(messageOf(error, "This couldn't be saved. Try again."));
    }
  }

  return (
    <form noValidate aria-labelledby={id} onSubmit={(event) => void save(event)} className="mt-6">
      <h3 id={id} className="text-sm font-medium">
        Starting values
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {isOn ? "Each fit starts from these, and new results go by them until there is one." : "New results go by these."} A change holds from
        your next result, in every Project. Results from before keep the values they had.
      </p>
      {VALUES.map(({ name, means }) => (
        <div key={name} className="mt-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={`${id}-${name}`} className="text-sm">
              {VALUE_NAMES[name]}
            </label>
            <span className="flex items-center gap-1.5 text-sm">
              <input
                id={`${id}-${name}`}
                inputMode="decimal"
                autoComplete="off"
                aria-describedby={`${id}-${name}-about`}
                aria-invalid={problem !== undefined && !isWithin(name, valueOf(name))}
                value={draft[name] ?? written(starting[name])}
                disabled={isSaving}
                onChange={({ target }) => {
                  setDraft((now) => ({ ...now, [name]: target.value }));
                  setWasSaved(false);
                  setProblem(undefined);
                }}
                className="h-9 w-20 rounded-md border border-input bg-background px-2 text-right tabular-nums outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive thumb:h-11"
              />
              %
            </span>
          </div>
          <p id={`${id}-${name}-about`} className="mt-1 text-sm text-muted-foreground">
            {means} It can be {limitsOf(name)}.
          </p>
        </div>
      ))}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!hasDraft || isSaving}>
          Save
        </Button>
        <ActionButton
          act={() => saveAs(STARTING)}
          otherwise="That couldn't be changed. Try again."
          disabled={isSaving || (areTheApps && !hasDraft)}
        >
          Use the app&apos;s values
        </ActionButton>
      </div>
      <div className="mt-2 min-h-5 text-sm">
        {problem ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : (
          <p role="status" className="text-muted-foreground">
            {wasSaved ? "Saved." : hasDraft ? "Not saved yet." : ""}
          </p>
        )}
      </div>
    </form>
  );
}
