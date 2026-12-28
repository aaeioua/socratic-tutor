"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MASTERED_FROM, STARTING } from "../../convex/mastery";
import type { Values } from "../../convex/mastery";
import { startOfDay } from "../../convex/reviewDates";
import type { nextReview } from "../../convex/reviewDates";
import { ActionButton } from "@/components/action-button";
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
const SAYS = { i_know_this: "I know this", i_dont_know_this: "I don't know this" };

/** What a Part's state is called. The Learner's word isn't a pass. */
function wordsFor({ state, onWord }: Pick<PartDetails, "state" | "onWord">) {
  return onWord ? "On your word" : PART[state].text;
}

const OUTCOME = {
  pass: { text: "Passed", colour: "text-passed" },
  miss: { text: "Missed", colour: "text-unsure" },
  not_counted: { text: "Not counted", colour: "text-muted-foreground" },
};

const WITHDRAWN = { text: "Withdrawn", colour: "text-muted-foreground" };
const WHY_WITHDRAWN = {
  tutor: "the tutor found that it had judged this wrongly",
  edit: "you edited this message",
  misread: "you said that the photo was misread",
};

function shownOutcome({ outcome, withdrawn }: Pick<Result, "outcome" | "withdrawn">) {
  return withdrawn ? WITHDRAWN : OUTCOME[outcome];
}

/** The same in words alone. */
export function statusLabel({ status, isDue }: { status: ConceptDetails["status"]; isDue: boolean }) {
  return `${STATUS[status].text}${isDue ? ", Due" : ""}`;
}

/** Where a Concept stands, with a mark if it is Due. That takes nothing away from its status. */
export function StatusText({ status, isDue }: { status: ConceptDetails["status"]; isDue: boolean }) {
  const { text, colour } = STATUS[status];
  return (
    <span className={cn("shrink-0 text-sm", colour)}>
      {text}
      {isDue && <> <span className="rounded-full border px-1.5 text-xs text-foreground">Due</span></>}
    </span>
  );
}

/** When a Concept is next to be reviewed, if it has been mastered. */
export function NextReview({ next }: { next: ReturnType<typeof nextReview> }) {
  if (next === undefined) return null;
  return <p className="text-sm text-muted-foreground">{reviewText(next)}</p>;
}

function reviewText(next: NonNullable<ReturnType<typeof nextReview>>) {
  if (next === "due") return "Due for Review now";
  if (next === "missed") return "You missed a Part, so it can be reviewed at any time";
  return `Next Review: ${dateOf(startOfDay(next), "UTC")}`;
}

/** Above a Thread: the Concept being taught, with a bar for each Part. */
export function CurrentConcept({ _id, name, parts }: Taught) {
  const { openConcept } = usePanel();
  const onWord = parts.filter((part) => part.onWord).length;
  const passed = parts.filter(({ state }) => state === "passed").length - onWord;
  const label = `${passed} of ${parts.length} Parts passed${onWord > 0 ? `, ${onWord} on your word` : ""}`;
  return (
    <button
      type="button"
      onClick={() => openConcept(_id)}
      className="flex shrink-0 items-center gap-3 border-b px-4 py-2 thumb:min-h-11 text-left text-sm hover:bg-secondary"
    >
      <span className="min-w-0 truncate font-medium">{name}</span>
      <span role="img" aria-label={label} className="flex shrink-0 gap-1">
        {parts.map(({ id, text, state, onWord }) => (
          <span key={id} title={`${text}: ${wordsFor({ state, onWord })}`} className={cn("h-1.5 w-5 rounded-full", PART[state].bar)} />
        ))}
      </span>
    </button>
  );
}

/** What was recorded of an answer. If that had a photo, the Learner can say that it was misread. */
export function ResultLine({ reply, concept, part, hadPhoto, ...result }: ResultShown & { reply: Id<"messages"> }) {
  const { openConcept } = usePanel();
  const photoWasMisread = useMutation(api.messages.photoWasMisread);
  const { text, colour } = shownOutcome(result);
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={() => openConcept(concept)}
        className="rounded-md thumb:min-h-11 text-right text-sm text-muted-foreground hover:underline"
      >
        <span className={colour}>{text}:</span> {part}
      </button>
      {hadPhoto && !result.withdrawn && (
        <ActionButton act={() => photoWasMisread({ reply })} otherwise="That couldn't be saved. Try again.">
          Photo was misread
        </ActionButton>
      )}
    </div>
  );
}

/** A Concept's Parts with the answers behind each, and how they add up. */
export function ConceptRecord({ concept }: { concept: Id<"concepts"> }) {
  const record = useQuery(api.learnerModel.get, { concept });
  if (!record) return null;

  return (
    <>
      {record.parts.length > 0 && <OwnWord concept={concept} {...record} />}
      <h3 className="mt-6 mb-2 font-semibold">Parts</h3>
      <ul className="divide-y">
        {record.parts.map((part) => (
          <li key={part.id} className="py-2">
            <Part {...part} />
          </li>
        ))}
      </ul>
      {record.removed.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 font-semibold">Removed Parts</h3>
          <ul className="divide-y">
            {record.removed.map(({ id, text, results }) => (
              <li key={id} className="py-2">
                <details>
                  <summary className="cursor-pointer thumb:py-2.5">{text}</summary>
                  <Answers results={results} />
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer thumb:py-3">How this is worked out</summary>
        <HowWorkedOut {...record} />
      </details>
    </>
  );
}

/** Lets the Learner overrule what the answers say, and shows where they have. */
function OwnWord({ concept, status, ownWord, corrections }: { concept: Id<"concepts"> } & ConceptDetails) {
  const correct = useMutation(api.learnerModel.correct);
  const button = (says: keyof typeof SAYS) => (
    <ActionButton act={() => correct({ concept, says })} otherwise="That couldn't be saved. Try again.">
      {SAYS[says]}
    </ActionButton>
  );
  return (
    <>
      {ownWord && <p className="mt-4 text-sm">Mastered on your own word.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {status !== "mastered" && button("i_know_this")}
        {status !== "not_started" && button("i_dont_know_this")}
      </div>
      {corrections.length > 0 && (
        <ul aria-label="What you said" className="mt-2 text-sm text-muted-foreground">
          {corrections.map(({ _id, at, says }) => (
            <li key={_id}>
              You said &ldquo;{SAYS[says]}&rdquo;, {dateOf(at)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function dateOf(at: number, timeZone?: string) {
  return new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone });
}

/** A Part and where it stands. */
export function PartLine(part: Omit<PartDetails, "results">) {
  return (
    <div className="flex items-baseline gap-3">
      <PartHeading text={part.text} state={part.state} says={wordsFor(part)} />
    </div>
  );
}

function PartHeading({ text, state, says }: Pick<PartDetails, "text" | "state"> & { says: string }) {
  return (
    <>
      <span className="min-w-0 flex-1">{text}</span>{" "}
      <span className={cn("shrink-0 text-sm", PART[state].colour)}>{says}</span>
    </>
  );
}

function Part({ results, ...part }: PartDetails) {
  if (results.length === 0) return <PartLine {...part} />;
  const says = part.state === "untouched" ? "Not asked again yet" : wordsFor(part);
  return (
    <details>
      <summary className="cursor-pointer thumb:py-2.5">
        {/* A summary that is a flex box has no arrow. */}
        <span className="inline-flex w-[calc(100%-1.25rem)] items-baseline gap-3 align-top">
          <PartHeading text={part.text} state={part.state} says={says} />
        </span>
      </summary>
      <Answers results={results} />
    </details>
  );
}

function Answers({ results }: { results: Result[] }) {
  return (
    <ol aria-label="Answers" className="mt-2 space-y-4 pl-5">
      {results.map((result) => (
        <li key={result._id}>
          <Answer {...result} />
        </li>
      ))}
    </ol>
  );
}

function Answer({ at, root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy }: Result) {
  const { text, colour } = shownOutcome({ outcome, withdrawn });
  const why = withdrawn
    ? `Withdrawn, because ${WHY_WITHDRAWN[withdrawnBy ?? "tutor"]}.`
    : outcome === "not_counted" && whyNotCounted(kind, replySeen);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <span className={colour}>{text}</span>, {dateOf(at)}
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
      {why && <p className="mt-1 text-sm text-muted-foreground">{why}</p>}
    </>
  );
}

function whyNotCounted(kind: Result["kind"], replySeen: Result["replySeen"]) {
  if (replySeen) return "Not counted, because you edited a message about this question, or said that its photo was misread, after seeing the reply.";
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

const threshold = Math.round(MASTERED_FROM * 100);

/** The estimate, never shown as enough before it is, nor as certain. */
export function EstimateText({ estimate }: Pick<ConceptDetails, "estimate">) {
  const most = estimate < MASTERED_FROM ? threshold - 1 : 99;
  return <>Estimate: {Math.min(Math.round(estimate * 100), most)}%</>;
}

/** A value in percent, or from the least to the most if the answers went by different ones. */
function percent(all: Values[], name: keyof Values) {
  const each = all.map((values) => Math.round(values[name] * 100));
  const [least, most] = [Math.min(...each), Math.max(...each)];
  return least === most ? `${least}%` : `${least} to ${most}%`;
}

function HowWorkedOut({ estimate, counted: count, corrections, values }: ConceptDetails) {
  const last = corrections.at(-1);
  const used = values.length > 0 ? values : [STARTING];
  return (
    <div className="mt-2 space-y-2 text-muted-foreground">
      <p>
        <EstimateText estimate={estimate} />, from {counted(count, "counted answer")}
        {last && ` since you said "${SAYS[last.says]}"`}.
      </p>
      {last && (
        <p>
          {last.says === "i_know_this"
            ? `Your word set it to ${threshold}%, with every Part there was then as passed. Only answers after that count.`
            : "Your word started it again from nothing. Only answers after that count."}
        </p>
      )}
      <p>
        This estimates how likely it is that you understand this Concept.
        {last?.says !== "i_know_this" && (
          <>
            {" "}
            It starts at {percent(used.slice(0, 1), "prior")}
            {count === 0 && ", or at the value in use when you give your first counted answer"}.
          </>
        )}{" "}
        A pass raises it and a miss usually lowers it. Answers that aren&apos;t counted don&apos;t change it.
      </p>
      <p>
        It allows for a lucky guess ({percent(used, "guess")}), for a slip although you understand it (
        {percent(used, "slip")}), and for learning something from each counted answer ({percent(used, "learn")}).
      </p>
      <p>
        The app fits these figures to your answers from time to time, unless you switch that off in Settings, where you can also set your own.
        A change holds only for later answers, so each answer here keeps the figures from when you gave it.
      </p>
      <p>
        A Concept is mastered at {threshold}% with every Part passed. After that, only a miss, your own word or a
        Part that you add takes that back.
      </p>
    </div>
  );
}
