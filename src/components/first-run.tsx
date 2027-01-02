"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { FREE_MODELS } from "../../convex/freeModels";
import type { NamedProvider } from "../../convex/schema";
import { ActionButton } from "@/components/action-button";
import { FreeTraining } from "@/components/free-training";
import { ShortTest } from "@/components/model-test";
import { Jobs, useOffered } from "@/components/models";
import { Ollama } from "@/components/ollama";
import { OpenRouterKey } from "@/components/openrouter-key";
import { ProblemText } from "@/components/problem";
import { RestoreFile } from "@/components/restore-backup";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { nameWithPlace } from "@/lib/model-name";
import { nothingToLose } from "@/lib/unsaved";

// How often the page looks whether the Learner has signed in to Claude.
const LOOK_EVERY = 5000;

const PROVIDERS: { value: NamedProvider; name: string; about: string }[] = [
  { value: "openrouter", name: "OpenRouter", about: "One key for models of many makers. You pay for what you use, or use its free models." },
  { value: "ollama", name: "Ollama", about: "Models on your own computer. They are free and private, but slower and weaker." },
  { value: "claude", name: "Claude Pro", about: "Your own subscription, through Claude Code." },
];

/** In place of the whole app in a new install, until the Learner has connected a provider and goes on. */
export function FirstRun({ engine, children }: { engine: string; children: ReactNode }) {
  const firstRun = useQuery(api.firstRun.get);
  const look = useAction(api.firstRun.look);
  const [hasFailed, setHasFailed] = useState(false);
  const isUnknown = firstRun?.shows === null;

  useEffect(() => {
    if (isUnknown) void nothingToLose(look()).catch(() => setHasFailed(true));
  }, [isUnknown, look]);

  if (!firstRun || (isUnknown && !hasFailed)) return null;
  return firstRun.shows === false ? children : <Connect {...firstRun} engine={engine} />;
}

function Connect({ engine, picked, filledFor }: { engine: string; picked?: NamedProvider; filledFor?: NamedProvider }) {
  const { openRouterKey, ollama, claude, onOllama, hasNoneOnOllama, offered, problem } = useOffered();
  const pick = useMutation(api.firstRun.pick).withOptimisticUpdate((store, { provider }) => {
    const before = store.getQuery(api.firstRun.get, {});
    if (before) store.setQuery(api.firstRun.get, {}, { ...before, picked: provider });
  });
  const inUse = useQuery(api.modelSettings.get);
  const provider = picked ?? (ollama?.isBeside ? "ollama" : undefined);
  const signIn = useSignIn(provider === "claude");
  const isConnected =
    (provider === "openrouter" && openRouterKey?.lastFour !== undefined) ||
    (provider === "ollama" && onOllama.list !== undefined && onOllama.list.length > 0) ||
    (provider === "claude" && signIn.isDone);
  const isFilled = isConnected && provider === filledFor;
  const fill = useFill(isConnected && !isFilled ? provider : undefined);
  const hasClaudeCode = claude.list !== undefined && claude.list.length > 0;

  return (
    <main className="h-(--app-height,100dvh) overflow-y-auto">
      <div className="mx-auto w-full max-w-xl px-6 pt-[6vh] pb-16 max-md:px-4 max-md:pt-6">
        <h1 className="text-2xl font-semibold tracking-tight">Connect a model to begin</h1>
        <p className="mt-2 mb-5 text-muted-foreground">The tutor needs one to talk to you. You can change it later, in Settings.</p>
        <Providers chosen={provider} onChoose={(provider) => void pick({ provider })} hasClaudeCode={hasClaudeCode} />
        {claude.problem && <Alert>The app couldn&apos;t find out whether Claude Pro can be used here. Reload the page to try again.</Alert>}

        {provider === "openrouter" && openRouterKey && <OpenRouterKey {...openRouterKey} isUsed />}
        {provider === "ollama" && ollama && (
          <>
            <Ollama {...ollama} engine={engine} isUsed hasNone={hasNoneOnOllama} />
            {onOllama.problem && <Alert>{onOllama.problem}</Alert>}
            {(onOllama.problem ?? hasNoneOnOllama) && (
              <Button variant="outline" size="sm" className="mt-3" onClick={onOllama.lookAgain}>
                Look again
              </Button>
            )}
            {onOllama.isLooking && <Status>Looking which models there are…</Status>}
          </>
        )}
        {provider === "claude" && <ClaudePro {...signIn} />}

        {isConnected && !isFilled && !fill.problem && <Status>Choosing the models…</Status>}
        {isConnected && !isFilled && fill.problem && (
          <>
            <Alert>{fill.problem}</Alert>
            <Button variant="outline" size="sm" className="mt-3" onClick={fill.tryAgain}>
              Try again
            </Button>
          </>
        )}
        {inUse && (isFilled || (isConnected && fill.problem)) && (
          // If they couldn't be filled in, the Learner can still choose them.
          <Start inUse={inUse} offered={offered} problem={problem} isReady={isFilled || Object.values(inUse).every((one) => !one || (one.provider ?? "claude") === provider)} />
        )}

        <details className="mt-10 border-t pt-6">
          <summary className="cursor-pointer font-medium thumb:py-2.5">I have a backup</summary>
          <RestoreFile />
        </details>
      </div>
    </main>
  );
}

function Providers(props: { chosen?: NamedProvider; onChoose: (provider: NamedProvider) => void; hasClaudeCode: boolean }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label="Provider" className="space-y-2">
      {PROVIDERS.filter(({ value }) => value !== "claude" || props.hasClaudeCode).map(({ value, name, about }) => (
        <label
          key={value}
          className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-accent/50 has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
        >
          <input
            type="radio"
            name={id}
            className="mt-1 accent-primary outline-none"
            aria-label={name}
            aria-describedby={`${id}-${value}`}
            checked={props.chosen === value}
            onChange={() => props.onChoose(value)}
          />
          <span className="min-w-0">
            <span className="font-medium">{name}</span>
            <span id={`${id}-${value}`} className="block text-sm text-muted-foreground">
              {about}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

type SignIn = { isDone: boolean; access?: FunctionReturnType<typeof api.access.check>; hasFailed: boolean };

/** How the sign-in to Claude stands. While there is none, the page looks again and again, because the Learner signs in elsewhere. */
function useSignIn(isWanted: boolean): SignIn {
  const check = useAction(api.access.check);
  const [access, setAccess] = useState<SignIn["access"]>();
  const [hasFailed, setHasFailed] = useState(false);
  const isDone = access !== undefined && !(access && "problem" in access);

  useEffect(() => {
    if (!isWanted || isDone) return;
    let isLooking = false;
    const look = async () => {
      if (isLooking) return;
      isLooking = true;
      try {
        setAccess(await nothingToLose(check({ resume: false })));
        setHasFailed(false);
      } catch {
        setHasFailed(true);
      } finally {
        isLooking = false;
      }
    };
    void look();
    const looking = setInterval(() => void look(), LOOK_EVERY);
    return () => clearInterval(looking);
  }, [check, isWanted, isDone]);

  return { isDone, access, hasFailed };
}

function ClaudePro({ isDone, access, hasFailed }: SignIn) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-8 border-t pt-8 text-sm">
      <h2 id={id} className="text-base font-semibold">
        Claude Pro
      </h2>
      {isDone && (
        <p role="status" className="mt-3">
          The app is signed in to Claude.
        </p>
      )}
      {access && "problem" in access && (
        <>
          <p className="mt-3">
            <ProblemText {...access.problem} />
          </p>
          <p role="status" className="mt-2 text-muted-foreground">
            This page goes on by itself once you have signed in.
          </p>
        </>
      )}
      {access === undefined && !hasFailed && <Status>Looking whether the app is signed in…</Status>}
      {hasFailed && !isDone && <Alert>The app couldn&apos;t ask Claude Code who is signed in. It tries again by itself.</Alert>}
    </section>
  );
}

/** Has the models of a provider filled in as soon as it is connected, and returns why that failed if it did. */
function useFill(provider?: NamedProvider) {
  const fill = useAction(api.firstRun.fill);
  const [problem, setProblem] = useState<string>();
  const [times, setTimes] = useState(0);

  useEffect(() => {
    if (!provider) return;
    let isOver = false;
    // Loading the page again does it again.
    nothingToLose(fill({ provider })).catch((error: unknown) => {
      if (!isOver) setProblem(messageOf(error, "The models couldn't be chosen. Try again."));
    });
    return () => {
      isOver = true;
      setProblem(undefined);
    };
  }, [fill, provider, times]);

  return { problem, tryAgain: () => setTimes((n) => n + 1) };
}

/** The models that were filled in, how the one for tutoring did on one answer, and the way on. */
function Start(props: Pick<ReturnType<typeof useOffered>, "offered" | "problem"> & { inUse: FunctionReturnType<typeof api.modelSettings.get>; isReady: boolean }) {
  const { inUse, offered, problem, isReady } = props;
  const router = useRouter();
  const finish = useMutation(api.firstRun.finish);
  const short = useQuery(api.modelTests.get, {})?.short;
  const { tutoring, concept_map: map, reading } = inUse;
  const names = new Set([tutoring, map, ...(reading ? [reading] : [])].map(nameWithPlace));
  const isTesting = !short || short.status === "running";

  return (
    <div className="mt-8 border-t pt-8">
      {isReady && tutoring.model === FREE_MODELS && (
        <p className="mb-4 text-sm">
          The free models cost nothing, but OpenRouter takes only so many requests to them a day, and they are often busy.
        </p>
      )}
      {isReady && !reading && <p className="mb-4 text-sm">None of these models reads images, so formulas and tables in a PDF may come out wrong.</p>}
      <details>
        <summary className="cursor-pointer wrap-anywhere thumb:py-2.5">{isReady ? `Models: ${[...names].join(" and ")}` : "Choose the models yourself"}</summary>
        <Jobs inUse={inUse} offered={offered} problem={problem} isFirstRun />
      </details>
      <FreeTraining />
      {isReady && (
        <>
          <div className="mt-6 min-h-5 text-sm">{short && <ShortTest {...short} />}</div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <ActionButton
              variant={isTesting ? "outline" : "default"}
              size="default"
              act={async () => {
                router.replace("/new");
                await finish();
              }}
              otherwise="That couldn't be saved. Try again."
            >
              {isTesting ? "Start without waiting" : "Start learning"}
            </ActionButton>
          </div>
        </>
      )}
    </div>
  );
}

const Status = ({ children }: { children: ReactNode }) => (
  <p role="status" className="mt-3 text-sm text-muted-foreground">
    {children}
  </p>
);

const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-3 text-sm text-destructive">
    {children}
  </p>
);
