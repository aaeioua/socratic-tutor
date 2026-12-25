"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { GUESS, LEARN, MASTERED_FROM, PRIOR, SLIP } from "../../convex/mastery";
import { Markdown } from "@/components/markdown";
import { counted } from "@/lib/counted";
import { usePanel } from "@/lib/reader";
import { cn } from "@/lib/utils";

type ConceptDetails = FunctionReturnType<typeof api.learnerModel.get>;
type PartDetails = ConceptDetails["parts"][number];
type Result = PartDetails["results"][number];
type Taught = NonNullable<FunctionReturnType<typeof api.threads.get>["concept"]>;
type ResultShown = NonNullable<FunctionReturnType<typeof api.messages.list>["page"][number]["result"]>;

const STATUS = {
  not_started: { text: "Not started", colour: "text-muted-foreground" },
  learning: { text: "Learning", colour: "text-unsure" },
  mastered: { text: "Mastered", colour: "text-passed" },
};
const PART = {
  untouched: { text: "Not asked yet", colour: "text-muted-foreground", bar: "bg-input" },
  shown: { text: "Shown, not passed", colour: "text-unsure", bar: "bg-unsure" },
  shaky: { text: "Asked, not passed", colour: "text-unsure", bar: "bg-unsure" },
  passed: { text: "Passed", colour: "text-passed", bar: "bg-passed" },
};
const OUTCOME = {
  pass: { text: "Passed", colour: "text-passed" },
  miss: { text: "Missed", colour: "text-unsure" },
  not_counted: { text: "Not counted", colour: "text-muted-foreground" },
};

export function StatusText({ status }: { status: ConceptDetails["status"] }) {
  const { text, colour } = STATUS[status];
  return <span className={cn("shrink-0 text-sm", colour)}>{text}</span>;
}

/** Above a Thread: the Concept being taught, with a bar for each Part. */
export function CurrentConcept({ _id, name, parts }: Taught) {
  const { openConcept } = usePanel();
  const passed = parts.filter(({ state }) => state === "passed").length;
  return (
    <button
      type="button"
      onClick={() => openConcept(_id)}
      className="flex shrink-0 items-center gap-3 border-b px-4 py-2 text-left text-sm hover:bg-secondary"
    >
      <span className="min-w-0 truncate font-medium">{name}</span>
      <span role="img" aria-label={`${passed} of ${parts.length} Parts passed`} className="flex shrink-0 gap-1">
        {parts.map(({ id, text, state }) => (
          <span key={id} title={`${text}: ${PART[state].text}`} className={cn("h-1.5 w-5 rounded-full", PART[state].bar)} />
        ))}
      </span>
    </button>
  );
}

/** What was recorded of an answer. */
export function ResultLine({ concept, part, outcome }: ResultShown) {
  const { openConcept } = usePanel();
  const { text, colour } = OUTCOME[outcome];
  return (
    <button
      type="button"
      onClick={() => openConcept(concept)}
      className="rounded-md text-right text-sm text-muted-foreground hover:underline"
    >
      <span className={colour}>{text}:</span> {part}
    </button>
  );
}

/** A Concept's Parts with the answers behind each, and how they add up. */
export function ConceptRecord({ concept }: { concept: Id<"concepts"> }) {
  const record = useQuery(api.learnerModel.get, { concept });
  if (!record) return null;

  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Parts</h3>
      <ul className="divide-y">
        {record.parts.map((part) => (
          <li key={part.id} className="py-2">
            <Part {...part} />
          </li>
        ))}
      </ul>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer">How this is worked out</summary>
        <HowWorkedOut {...record} />
      </details>
    </>
  );
}

function Part({ text, state, results }: PartDetails) {
  const heading = (
    <>
      <span className="min-w-0 flex-1">{text}</span>{" "}
      <span className={cn("shrink-0 text-sm", PART[state].colour)}>{PART[state].text}</span>
    </>
  );
  if (results.length === 0) return <div className="flex items-baseline gap-3">{heading}</div>;
  return (
    <details>
      <summary className="cursor-pointer">
        {/* A summary that is a flex box has no arrow. */}
        <span className="inline-flex w-[calc(100%-1.25rem)] items-baseline gap-3 align-top">{heading}</span>
      </summary>
      <ol aria-label="Answers" className="mt-2 space-y-4 pl-5">
        {results.map((result) => (
          <li key={result._id}>
            <Answer {...result} />
          </li>
        ))}
      </ol>
    </details>
  );
}

function Answer({ at, root, question, answer, kind, outcome }: Result) {
  const { text, colour } = OUTCOME[outcome];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <span className={colour}>{text}</span>, {new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" })}
      </p>
      <Markdown text={question} />
      {root && (
        <div className="text-sm text-muted-foreground">
          A step towards: <Markdown text={root} />
        </div>
      )}
      <div className="mt-1 border-l-2 pl-3">
        <Markdown text={answer} />
      </div>
      {outcome === "not_counted" && <p className="mt-1 text-sm text-muted-foreground">{whyNotCounted(kind)}</p>}
    </>
  );
}

function whyNotCounted(kind: Result["kind"]) {
  switch (kind) {
    case "right":
      return "Not counted, because it came after a hint, an explanation or another reply that may have helped.";
    case "right_no_reason":
      return "Not counted, because it was right but had no reason.";
    case "partial":
      return "Not counted, because something was missing from it.";
    case "wants_answer":
      return "Not counted, because you asked to be told.";
    default:
      return "Not counted.";
  }
}

function HowWorkedOut({ estimate, counted: count }: ConceptDetails) {
  const threshold = Math.round(MASTERED_FROM * 100);
  // Never shown as reached before it is, nor as certain.
  const most = estimate < MASTERED_FROM ? threshold - 1 : 99;
  return (
    <div className="mt-2 space-y-2 text-muted-foreground">
      <p>
        Estimate: {Math.min(Math.round(estimate * 100), most)}%, from {counted(count, "counted answer")}.
      </p>
      <p>
        This estimates how likely it is that you understand this Concept. It starts at {PRIOR * 100}%. A pass raises it
        and a miss lowers it. Answers that aren&apos;t counted don&apos;t change it.
      </p>
      <p>
        It allows for a lucky guess ({GUESS * 100}%), for a slip although you understand it ({SLIP * 100}%), and for
        learning something from each counted answer ({LEARN * 100}%).
      </p>
      <p>
        A Concept is mastered at {threshold}% with every Part passed. After that, only a miss takes it back to
        learning.
      </p>
    </div>
  );
}
