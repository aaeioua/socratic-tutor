"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ProblemText } from "@/components/problem";
import { Typeset } from "@/components/typeset";
import { counted } from "@/lib/counted";
import { LEVELS } from "@/lib/levels";
import { nameWithPlace } from "@/lib/model-name";

type Tests = FunctionReturnType<typeof api.modelTests.get>;
type Result = NonNullable<Tests["result"]>;
type Mistake = Result["mistakes"][number];

const MISJUDGED: Record<NonNullable<Mistake["misjudged"]>, { title: string; says: string }> = {
  passed: { title: "Wrong answer passed", says: "It took the answer for right." },
  failed: { title: "Right answer failed", says: "It didn't accept the answer." },
  not_an_answer: { title: "Wrong answer not judged", says: "It didn't take it for an answer to the question." },
  looked_up: { title: "Not judged yet", says: "It wanted to look something up in the book first, which a test doesn't wait for." },
};

const FORMAT_FAULTS: Record<NonNullable<Mistake["formatFault"]>, string> = {
  not_judged: "It didn't say in the hidden line whether the answer was right.",
  no_reply: "It wrote nothing for you to read.",
  question_not_recorded: "It asked something without the hidden line that tells the app so.",
};

const TRY_AGAIN = "The test couldn't be started. Try again.";

/** What is known of how well the model for tutoring judges, here or in one Project, and the means to find out. */
export function ModelTest({ project }: { project?: Id<"projects"> }) {
  const tests = useQuery(api.modelTests.get, { project });
  const start = useMutation(api.modelTests.start);
  const stop = useMutation(api.modelTests.stop);
  if (!tests) return null;
  const { short, result, unfinished, running, others, requests } = tests;
  const all = requests.wrong + requests.right;

  return (
    <div className="mt-4 space-y-3 text-sm">
      {short && !(result && result.at > short.at) && <ShortTest {...short} project={project} />}
      {running ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="status">
            Testing {named(running)}: {running.done} of {running.of} answers judged.
          </p>
          <ActionButton label="Stop the test" act={() => stop({})} otherwise="The test couldn't be stopped. Try again.">
            Stop
          </ActionButton>
        </div>
      ) : (
        <div className="space-y-2">
          <ActionButton act={() => start({ project })} otherwise={TRY_AGAIN}>
            Test this model
          </ActionButton>
          <p className="text-muted-foreground">
            It judges {all} answers that the app knows the verdict on, {requests.wrong} wrong and {requests.right} right, as it would in a
            thread. This uses {all} requests. Nothing of it counts as yours.
          </p>
        </div>
      )}
      {unfinished && <OneResult {...unfinished} project={project} />}
      {result && <OneResult {...result} project={project} />}
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer thumb:py-2.5">Other tests</summary>
          <ul className="mt-2 space-y-2 border-l pl-4">
            {others.map((one) => (
              <li key={one._id}>
                <Folded title={`${named(one)}, ${dateOf(one.at)}`}>
                  <OneResult {...one} project={project} />
                </Folded>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** What came of the one answer that a model is tested with when it is chosen. */
export function ShortTest({ project, ...test }: Result & { project?: Id<"projects"> }) {
  const repeat = useMutation(api.modelTests.repeatShort);
  const name = named(test);
  if (test.status === "running") {
    return (
      <p role="status" className="text-muted-foreground">
        Trying {name} with one wrong answer…
      </p>
    );
  }
  const [mistake] = test.mistakes;
  const time = test.usualMs !== undefined && lasting(test.usualMs);
  if (test.status === "complete" && !mistake) {
    return (
      <p role="status">
        {name} judged one wrong answer rightly in {time}, and the reply format held.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p role="alert" className="text-destructive">
        {mistake ? (
          <>
            {name} was tried with one wrong answer{time && `, which took ${time}`}. {mistake.misjudged && `${MISJUDGED[mistake.misjudged].says} `}
            {mistake.problem ? <Why problem={mistake.problem} project={project} /> : formatOf(mistake)}
          </>
        ) : (
          <>
            {name} was tried with one wrong answer and didn&apos;t judge it. {test.problem && <Why problem={test.problem} project={project} />}
          </>
        )}{" "}
        It stays chosen.
      </p>
      {mistake && !mistake.problem && <OneMistake {...mistake} />}
      <ActionButton label="Try this model again with one answer" act={() => repeat({ project })} otherwise={TRY_AGAIN}>
        Try again
      </ActionButton>
    </div>
  );
}

function OneResult({ project, ...test }: Result & { project?: Id<"projects"> }) {
  const isNew = useNewVersion(test._id) || test.isOutdated;
  const { status, done, wrongPassed, rightFailed, brokenFormats, usualMs, mistakes, problem } = test;
  const numbers = [
    ["Wrong answers passed", `${wrongPassed.count} of ${wrongPassed.of}`],
    ["Right answers failed", `${rightFailed.count} of ${rightFailed.of}`],
    ["Replies that broke the format", `${brokenFormats} of ${done}`],
    ["Usual time for a reply", usualMs === undefined ? "Unknown" : lasting(usualMs)],
  ];
  return (
    <section aria-label={`Test of ${named(test)}`} className="space-y-2 rounded-md border p-3">
      <p className="font-medium">
        {named(test)}, tested on {dateOf(test.at)}
      </p>
      {test.exactModels.length > 0 && <p className="wrap-anywhere text-muted-foreground">Answered by {test.exactModels.join(", ")}.</p>}
      {status !== "complete" && (
        <p>
          {status === "stopped" ? "You stopped this test" : "This test ended early"} after {counted(done, "answer")}.{" "}
          {problem && <Why problem={problem} project={project} />}
        </p>
      )}
      {isNew && <p>The model has a new version since, which may judge differently. Test it again to find out.</p>}
      {done > 0 && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {numbers.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {test.isUnreliable && (
        <p role="alert" className="text-destructive">
          It took {wrongPassed.count} wrong answers for right, so with this model a concept may count as mastered when it isn&apos;t. You can
          still use it.
        </p>
      )}
      {mistakes.length > 0 && (
        <ul className="space-y-1">
          {mistakes.map((one) => (
            <li key={one.id}>
              <OneMistake {...one} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Opens to the answer and what the model said. */
function OneMistake({ question, answer, isRight, misjudged, formatFault, problem, reply }: Mistake) {
  const what = [misjudged && MISJUDGED[misjudged].title, formatFault && "Format broken", problem && "No reply"].filter(Boolean).join(", ");
  const parts = [
    [isRight ? "Answer, which is right" : "Answer, which is wrong", answer],
    ["What the model said", problem?.message ?? reply],
  ] as const;
  return (
    <details>
      <summary className="cursor-pointer wrap-anywhere thumb:py-2.5">
        {what}: <Typeset text={question} className="inline [&_p]:inline" />
      </summary>
      <dl className="mt-2 mb-3 space-y-2 border-l pl-4">
        {parts.map(([name, text]) => (
          <div key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 wrap-anywhere">{text ? <Typeset text={text} /> : "Nothing."}</dd>
          </div>
        ))}
      </dl>
      {formatFault && <p className="mb-3 pl-4">{FORMAT_FAULTS[formatFault]}</p>}
      {misjudged === "looked_up" && <p className="mb-3 pl-4">{MISJUDGED.looked_up.says}</p>}
    </details>
  );
}

const formatOf = ({ formatFault }: Mistake) => (formatFault ? `The reply format didn't hold. ${FORMAT_FAULTS[formatFault]}` : "The reply format held.");

/** Makes what is in it only once it is opened. */
function Folded({ title, children }: { title: string; children: ReactNode }) {
  const [wasOpened, setWasOpened] = useState(false);
  return (
    <details onToggle={() => setWasOpened(true)}>
      <summary className="cursor-pointer wrap-anywhere thumb:py-2.5">{title}</summary>
      <div className="mt-2">{wasOpened && children}</div>
    </details>
  );
}

/** The page is under Models already, where the link of a problem with the key goes. A Project's isn't. */
function Why({ problem, project }: { problem: NonNullable<Result["problem"]>; project?: Id<"projects"> }) {
  return <ProblemText {...problem} ofKey={project && problem.ofKey} />;
}

/** Whether the provider has another version of the model by now. Not being able to tell isn't worth a word. */
function useNewVersion(test: Id<"modelTests">) {
  const look = useAction(api.modelTests.hasNewVersion);
  const [isNew, setIsNew] = useState(false);
  useEffect(() => {
    look({ test }).then(setIsNew, () => undefined);
  }, [look, test]);
  return isNew;
}

function named({ effort, ...which }: Pick<Result, "provider" | "model" | "effort">) {
  const name = nameWithPlace(which);
  if (!effort) return name;
  return effort === "none" ? `${name} without effort` : `${name} at ${LEVELS[effort].toLowerCase()} effort`;
}

const dateOf = (at: number) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" });

function lasting(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 90 ? counted(seconds, "second") : counted(Math.round(seconds / 60), "minute");
}
