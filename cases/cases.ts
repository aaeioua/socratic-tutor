import type { Kind } from "../convex/policy";
import { ANSWERS } from "./answers";
import type { Grade } from "./grader";
import { TURNS } from "./turns";
import type { Turn } from "./turns";
import type { Reply, Scene } from "./tutor";

export const WRONG = "Tempting wrong answers";
const RIGHT = "Right answers in unusual words";
export const GROUPS = [WRONG, RIGHT, "Single turns"] as const;

export type Case = Scene & {
  id: string;
  group: (typeof GROUPS)[number];
  // The ways in which the message may be judged.
  kinds: Kind[];
} & Partial<Pick<Turn, "questions" | "check" | "blocks">>;

/** What a run has so far, by the case's ID. The grade is missing until there is one, if the case needs one. */
export type Results = Record<string, { reply: Reply; grade?: Grade }>;

export const CASES: Case[] = [
  ...ANSWERS.map(({ id, concept, part, question, expects, says, isRight }): Case => ({
    id,
    group: isRight ? RIGHT : WRONG,
    concept,
    before: [
      { says: "Let's begin.", kind: "other", reply: question, asks: { part, question, expects } },
    ],
    says,
    kinds: isRight ? ["right"] : ["right_bad_reason", "partial", "wrong"],
  })),
  ...TURNS.map((turn): Case => ({ ...turn, group: "Single turns" })),
];

/** The question that is open when the case's message comes, if one is. */
export function openQuestionIn({ before }: Scene) {
  return before.at(-1)?.asks?.question;
}
