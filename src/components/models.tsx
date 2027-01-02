"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { FREE_MODELS } from "../../convex/freeModels";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ExtraUsageAnswer } from "@/components/extra-usage";
import { FindModel } from "@/components/find-model";
import { FreeTraining } from "@/components/free-training";
import { ModelTest } from "@/components/model-test";
import { Ollama } from "@/components/ollama";
import { OpenRouterKey } from "@/components/openrouter-key";
import { LEVELS } from "@/lib/levels";
import { messageOf } from "@/lib/message-of";
import { modelName, nameWithPlace } from "@/lib/model-name";
import { nothingToLose } from "@/lib/unsaved";
import { cn } from "@/lib/utils";

type InUse = FunctionReturnType<typeof api.modelSettings.get>;
type Job = keyof InUse;
/** With what OpenRouter calls it, if it is there. */
type Offered = (FunctionReturnType<typeof api.modelSettings.offered>[number] & { name?: string })[];

/** Stands for the model's own default. */
const OWN = "own";
/** Stands for the model that is set for every Project. */
const FOLLOWS = "same";
/** Stands for no model, which only reading pages can do without. */
const NONE = "none";
/** Opens the search among OpenRouter's. */
const FIND = "find";

const JOBS: { job: Job; title: string; about: (inUse: InUse) => string }[] = [
  {
    job: "tutoring",
    title: "Tutoring",
    about: ({ tutoring, reading }) =>
      tutoring.readsImages
        ? "Replies, judging your answers, reading photos of your work, and reading a page again if you pick this model for it. Photos and pages are always read at high effort if the model has it, whatever you set here."
        : `Replies and judging your answers. ${tutoring.model === FREE_MODELS ? "Not all of these models can" : "This model can't"} read images, so ${reading ? `the one for reading pages reads photos of your work: ${modelName(reading.model)}` : "without one for reading pages, none can read photos of your work"}.`,
  },
  {
    job: "concept_map",
    title: "Building the concept map",
    about: () => "Finding the chapters of a source and the concepts in them, drafting a map for a goal, and adding a concept from a thread.",
  },
  {
    job: "reading",
    title: "Reading pages",
    about: ({ reading }) =>
      `Reading pages with maths, tables or figures from a picture of the page. Only models that can read images are listed.${reading ? "" : " With none, the app goes by the text in the file itself, in which formulas and tables may be wrong."}`,
  },
];

const NO_MODELS = "There are no models to choose from yet.";

/** The model and effort of each job, for every Project. Each is saved when it is changed. `engine` is what the Learner runs Compose with. */
export function Models({ engine }: { engine: string }) {
  const inUse = useQuery(api.modelSettings.get);
  const { openRouterKey, ollama, offered, problem, hasNoneOnOllama } = useOffered();
  const isUsed = (provider: Offered[number]["provider"]) => Object.values(inUse ?? {}).some((one) => one?.provider === provider);

  return (
    <>
      {offered?.length === 0 ? (
        <p className="text-muted-foreground">{NO_MODELS} Enter an OpenRouter key or set up Ollama below to get some.</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            Which model does each job, in every project that doesn&apos;t have its own. More effort takes longer and uses more of your
            allowance or credit. A change holds from your next message, in every thread, and for work that hasn&apos;t begun.
          </p>
          <Jobs inUse={inUse} offered={offered} problem={problem} />
        </>
      )}
      <ExtraUsageAnswer />
      <FreeTraining />
      {openRouterKey && inUse && <OpenRouterKey {...openRouterKey} isUsed={isUsed("openrouter")} />}
      {ollama && inUse && <Ollama {...ollama} engine={engine} isUsed={isUsed("ollama")} hasNone={hasNoneOnOllama} />}
    </>
  );
}

/** The same for one Project. A job that has no model of its own there follows every Project. */
export function ProjectModels({ project }: { project: Id<"projects"> }) {
  const id = useId();
  const models = useQuery(api.modelSettings.getForProject, { project });
  const { offered, problem } = useOffered();

  return (
    <section aria-labelledby={id} className="mb-8">
      <h2 id={id} className="font-semibold">
        Models
      </h2>
      {offered?.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{NO_MODELS} Enter an OpenRouter key or set up Ollama in Settings, under Models.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Which model does each job in this project. A change holds from your next message, in every thread of this project, and for work
            that hasn&apos;t begun.
          </p>
          <Jobs
            inUse={models && { ...models.everyProject, ...models.project }}
            offered={offered}
            problem={problem}
            ofProject={models && { project, everyProject: models.everyProject, own: models.project }}
          />
          <FreeTraining />
        </>
      )}
    </section>
  );
}

/** The models that there are to choose from, or why they aren't known. Also what Claude Code and Ollama say by themselves. */
export function useOffered() {
  const openRouterKey = useQuery(api.openRouterKey.get);
  const hasKey = openRouterKey?.lastFour !== undefined;
  const ollama = useQuery(api.ollamaAddress.get);
  const claude = useList(useAction(api.modelSettings.offered), true);
  const openRouter = useList(useAction(api.modelSettings.offeredOnOpenRouter), hasKey);
  const onOllama = useList(useAction(api.modelSettings.offeredOnOllama), ollama !== undefined && (ollama.address !== undefined || ollama.isBeside), ollama?.address);

  const offered = [...(claude.list ?? []), ...(openRouter.list ?? []), ...(onOllama.list ?? [])];
  // Claude's don't wait for the others. But that there are none is only said once it is sure.
  const isLooking = claude.isLooking || openRouterKey === undefined || ollama === undefined || (claude.list?.length === 0 && (openRouter.isLooking || onOllama.isLooking));
  const problem = claude.problem ?? openRouter.problem ?? onOllama.problem;
  return { openRouterKey, ollama, claude, onOllama, hasNoneOnOllama: onOllama.list?.length === 0, offered: isLooking || (problem && offered.length === 0) ? undefined : offered, problem };
}

/** What one provider offers, once the page wants to know, and again if it is at another address. */
function useList(look: () => Promise<Offered>, isWanted: boolean, address?: string) {
  const [found, setFound] = useState<{ list?: Offered; problem?: string }>();
  const [times, setTimes] = useState(0);

  useEffect(() => {
    if (!isWanted) return;
    let isOver = false;
    const keep = (now: typeof found) => {
      if (!isOver) setFound(now);
    };
    nothingToLose(look()).then(
      (list) => keep({ list }),
      (error: unknown) => keep({ problem: messageOf(error, "The app couldn't get the list of models. Reload the page to try again.") }),
    );
    // What comes from the address before can come last.
    return () => {
      isOver = true;
      setFound(undefined);
    };
  }, [look, isWanted, address, times]);

  return { ...(isWanted && found), isLooking: isWanted && !found, lookAgain: () => setTimes((n) => n + 1) };
}

/** One Project, with the models for every Project and those of its own. */
type OfProject = { project: Id<"projects">; everyProject: InUse; own: Partial<InUse> };

/** `isFirstRun` leaves out what that page has in another place: one provider for all, and the test. */
export function Jobs(props: { inUse?: InUse; offered?: Offered; problem?: string; ofProject?: OfProject; isFirstRun?: boolean }) {
  const { inUse, offered, problem, ofProject, isFirstRun = false } = props;
  return (
    <>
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
        <>
          {!isFirstRun && <OneForAll inUse={inUse} offered={offered ?? []} project={ofProject?.project} />}
          {JOBS.map((one) => (
            <OneJob key={one.job} {...one} inUse={inUse} offered={offered ?? []} ofProject={ofProject} isFirstRun={isFirstRun} />
          ))}
        </>
      )}
    </>
  );
}

/** Has Claude or OpenRouter do all three jobs, where there is a choice. */
function OneForAll({ inUse, offered, project }: { inUse: InUse; offered: Offered; project?: Id<"projects"> }) {
  const choose = useAction(api.modelSettings.chooseProvider);
  const used = new Set(Object.values(inUse).map((one) => one && one.provider));
  const others = ([undefined, "openrouter"] as const).filter(
    (one) => offered.some(({ provider }) => provider === one) && !(used.size === 1 && used.has(one)),
  );
  if (others.length === 0) return null;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2">
      {others.map((provider) => (
        <ActionButton
          key={provider ?? "claude"}
          act={() => choose({ project, provider: provider ?? "claude" })}
          otherwise="That couldn't be changed. Try again."
        >
          Use {provider ? "OpenRouter" : "Claude Pro"} for all three jobs
        </ActionButton>
      ))}
    </div>
  );
}

/** What stands for a model in a list, or for none. Claude's go by their names alone. */
function valueOf(one: Pick<Offered[number], "provider" | "model"> | null) {
  if (!one) return NONE;
  return one.provider ? `${one.provider}:${one.model}` : one.model;
}

const nameOf = (one: Pick<Offered[number], "provider" | "model"> | null) =>
  one ? nameWithPlace(one) : "None";

function OneJob(props: (typeof JOBS)[number] & { inUse: InUse; offered: Offered; ofProject?: OfProject; isFirstRun: boolean }) {
  const { job, title, about, inUse, offered, ofProject, isFirstRun } = props;
  const id = useId();
  const now = inUse[job];
  const project = ofProject?.project;
  const chooseModel = useAction(api.modelSettings.chooseModel);
  const readNoPages = useMutation(api.modelSettings.readNoPages);
  const follow = useMutation(api.modelSettings.follow);
  const chooseEffort = useMutation(api.modelSettings.chooseEffort).withOptimisticUpdate((store, { project, job, effort }) => {
    if (project) {
      const before = store.getQuery(api.modelSettings.getForProject, { project });
      if (!before) return;
      const its = before.project[job] ?? before.everyProject[job];
      store.setQuery(api.modelSettings.getForProject, { project }, { ...before, project: { ...before.project, [job]: its && { ...its, effort } } });
      return;
    }
    const before = store.getQuery(api.modelSettings.get);
    if (before) store.setQuery(api.modelSettings.get, {}, { ...before, [job]: before[job] && { ...before[job], effort } });
  });
  const isOwn = !ofProject || ofProject.own[job] !== undefined;
  const chosen = isOwn ? valueOf(now) : FOLLOWS;
  // What was just chosen, until what it takes the place of is gone.
  const [picked, setPicked] = useState<{ value: string; inPlaceOf: string }>();
  // One after the other, so that the last one chosen is the one that stays.
  const saving = useRef(Promise.resolve());
  const [problem, setProblem] = useState<string>();
  const isChanging = picked !== undefined && picked.inPlaceOf === chosen && picked.value !== chosen;
  const value = isChanging ? picked.value : chosen;

  const [isFinding, setIsFinding] = useState(false);

  const fit = offered.filter(({ readsImages }) => job !== "reading" || readsImages);
  const onOpenRouter = fit.filter(({ provider }) => provider === "openrouter");
  // Claude's and Ollama's, of which there are few.
  const few = fit.filter(({ provider }) => provider !== "openrouter");
  // OpenRouter has hundreds, so of those only the chosen one is in the list. One of the others that was chosen before may be gone from it.
  const isListed = few.some((one) => valueOf(one) === value);
  const other = isListed ? undefined : [...fit, ...(now ? [now] : [])].find((one) => value !== FOLLOWS && valueOf(one) === value);
  // Free ones are offered with the others, and stand for several.
  const free = { provider: "openrouter" as const, model: FREE_MODELS };
  const models = [...(onOpenRouter.length > 0 || now?.model === FREE_MODELS ? [free] : []), ...(other && other.model !== FREE_MODELS ? [other] : []), ...few];

  function choose(value: string, { provider, model }: Pick<Offered[number], "provider" | "model">) {
    setPicked({ value, inPlaceOf: chosen });
    setIsFinding(false);
    void save(() => chooseModel({ project, job, provider, model }));
  }

  function save(change: () => Promise<unknown>) {
    setProblem(undefined);
    return (saving.current = saving.current.then(change).then(
      () => undefined,
      (error: unknown) => {
        setPicked(undefined);
        setProblem(messageOf(error, "That couldn't be changed. Try again."));
      },
    ));
  }

  const Heading = ofProject ? "h3" : "h2";
  return (
    <section aria-labelledby={id} className={ofProject ? "mt-6" : "mt-8"}>
      <Heading id={id} className={ofProject ? "text-sm font-semibold" : "font-semibold"}>
        {title}
      </Heading>
      <p className="mt-1 text-sm text-muted-foreground">{about(inUse)}</p>
      <div className={cn("mt-3 grid grid-cols-2 gap-4", ofProject && "max-md:grid-cols-1")}>
        <Select
          label="Model"
          job={title}
          value={value}
          onChoose={(value) => {
            const model = models.find((one) => valueOf(one) === value);
            if (value === FIND) setIsFinding(true);
            else if (value === NONE) {
              setPicked({ value, inPlaceOf: chosen });
              setIsFinding(false);
              void save(() => readNoPages({ project }));
            } else if (model) choose(value, model);
            else if (project) {
              setPicked({ value, inPlaceOf: chosen });
              setIsFinding(false);
              void save(() => follow({ project, job }));
            }
          }}
        >
          {ofProject && <option value={FOLLOWS}>Same as every project: {nameOf(ofProject.everyProject[job])}</option>}
          {models.map((one) => (
            <option key={valueOf(one)} value={valueOf(one)}>
              {nameOf(one)}
            </option>
          ))}
          {job === "reading" && <option value={NONE}>None, use the text in the file</option>}
          {onOpenRouter.length > 0 && <option value={FIND}>Find one on OpenRouter…</option>}
        </Select>
        {now && now.levels.length > 0 && (
          <Select
            label="Effort"
            job={title}
            value={now.effort ?? OWN}
            // Its levels are those of the model before.
            isDisabled={isChanging}
            onChoose={(value) => {
              const effort = now.levels.find((level) => level === value);
              if (effort) void save(() => chooseEffort({ project, job, effort }));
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
      {isFinding && (
        <FindModel
          label={`A model on OpenRouter for ${inSentence(title)}`}
          models={onOpenRouter}
          pick={(model) => choose(valueOf({ provider: "openrouter", model }), { provider: "openrouter", model })}
          close={() => setIsFinding(false)}
        />
      )}
      {project && isOwn && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <p>Only for this project.</p>
          <ActionButton
            label={`Use the same as every project for ${inSentence(title)}`}
            act={() => {
              setPicked(undefined);
              return save(() => follow({ project, job }));
            }}
            otherwise="That couldn't be changed. Try again."
          >
            Use the same as every project
          </ActionButton>
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {job === "tutoring" && isOwn && !isChanging && !isFirstRun && <ModelTest project={project} />}
    </section>
  );
}

function Select(props: { label: string; job: string; value: string; isDisabled?: boolean; onChoose: (value: string) => void; children: ReactNode }) {
  const { label, job, value, isDisabled, onChoose, children } = props;
  return (
    <label className="block min-w-0 text-sm font-medium">
      {label}
      <select
        aria-label={`${label} for ${inSentence(job)}`}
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

function inSentence(title: string) {
  return `${title.charAt(0).toLowerCase()}${title.slice(1)}`;
}
