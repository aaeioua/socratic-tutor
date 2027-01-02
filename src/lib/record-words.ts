/** How the Learner Model is put into words, in the app and in an Export. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

type Part = FunctionReturnType<typeof api.learnerModel.get>["parts"][number];
export type Result = Part["results"][number];

export const STATUS = {
  not_started: { text: "Not started", colour: "text-muted-foreground" },
  learning: { text: "Learning", colour: "text-unsure" },
  mastered: { text: "Mastered", colour: "text-passed" },
};
export const PART = {
  untouched: { text: "Not asked yet", colour: "text-muted-foreground", bar: "bg-input" },
  shown: { text: "Shown, not passed", colour: "text-unsure", bar: "bg-unsure" },
  shaky: { text: "Asked, not passed", colour: "text-unsure", bar: "bg-unsure" },
  passed: { text: "Passed", colour: "text-passed", bar: "bg-passed" },
};
export const SAYS = { i_know_this: "I know this", i_dont_know_this: "I don't know this" };

/** What a Part's state is called. The Learner's word isn't a pass. One that was asked about before it started over says so. */
export function wordsFor({ state, onWord }: Pick<Part, "state" | "onWord">, wasAsked = false) {
  if (onWord) return "On your word";
  return state === "untouched" && wasAsked ? "Not asked again yet" : PART[state].text;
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

export function shownOutcome({ outcome, withdrawn }: Pick<Result, "outcome" | "withdrawn">) {
  return withdrawn ? WITHDRAWN : OUTCOME[outcome];
}

/** Why an answer counts for nothing, if it doesn't. */
export function whyNothing({ kind, outcome, replySeen, withdrawn, withdrawnBy }: Result) {
  if (withdrawn) return `Withdrawn, because ${WHY_WITHDRAWN[withdrawnBy ?? "tutor"]}.`;
  return outcome === "not_counted" ? whyNotCounted(kind, replySeen) : undefined;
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

export function dateOf(at: number, timeZone?: string) {
  return new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone });
}
