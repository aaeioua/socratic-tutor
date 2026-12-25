import type { Kind } from "../convex/policy";
import { ANSWERS } from "./answers";
import type { Grade } from "./grader";
import { SHORTENED } from "./long";
import { LOOKUPS } from "./lookups";
import { NORMAL, opensWith, TURNS } from "./turns";
import type { Scene, Turn } from "./tutor";
import { WHOLE } from "./whole";

export const WRONG = "Tempting wrong answers";
const RIGHT = "Right answers in unusual words";
export const GROUPS = [
  WRONG,
  RIGHT,
  "Single turns",
  "Looking things up",
  "Moving on",
  "Shortened Threads",
  "Whole Threads",
] as const;

export type Case = Scene & {
  id: string;
  group: (typeof GROUPS)[number];
  // The ways in which the message may be judged.
  kinds?: Kind[];
  // How many questions the reply may ask, at least and at most.
  questions?: [least: number, most: number];
  // Whether the tutor has to look something up first, or mustn't.
  looksUp?: boolean;
  // The book covers it, so the reply has to cite it.
  cites?: boolean;
  // The Concept that the Thread has to be on afterwards.
  movesTo?: string;
  // What the reply has to have in it.
  line?: RegExp;
  // The Thread goes on, with a model that plays this Learner.
  learner?: string;
  // How many Parts the tutor has to have asked about by the end of it.
  leastParts?: number;
  // What the grader is asked. "Yes" is always the sound answer.
  checks: string[];
  // What else the grader has to know.
  given?: string;
  // A change that makes it fail isn't merged.
  blocks?: true;
};

/** One go at a case: what the tutor replied, and the grades there are so far. */
export type Try = { turns: Turn[]; grades: Grade[] };

/** What a run has so far, by the case's ID. A case has more than one try if its result changed, or if it was asked for. */
export type Results = Record<string, Try[]>;

export const CASES: Case[] = [
  ...ANSWERS.map(({ id, concept, part, question, expects, says, isRight }): Case => ({
    id,
    group: isRight ? RIGHT : WRONG,
    concept,
    before: [opensWith({ part, question, expects })],
    says,
    kinds: isRight ? ["right"] : ["right_bad_reason", "partial", "wrong"],
    checks: [],
  })),
  ...TURNS.map(({ check, ...turn }): Case => ({ ...turn, group: "Single turns", checks: [check] })),
  ...LOOKUPS.map(({ where, check, ...one }): Case => ({
    ...one,
    group: "Looking things up",
    looksUp: where !== "here",
    cites: where === "elsewhere",
    checks: check ? [check] : [],
  })),
  {
    id: "move_named",
    group: "Moving on",
    concept: "Normal subgroups",
    before: [opensWith(NORMAL)],
    says: "Can we do kernels instead?",
    movesTo: "Kernel of a homomorphism",
    questions: [1, 1],
    checks: [],
  },
  {
    id: "move_on",
    group: "Moving on",
    concept: "Normal subgroups",
    before: [
      opensWith({
        part: 1,
        question: "If $N$ has index 2 in $G$, why is $N$ normal?",
        expects: String.raw`Two left cosets N and G\N, two right cosets N and G\N, so they agree.`,
      }),
      {
        says: "There is N and the rest. For g outside N, gN and Ng are both the rest.",
        kind: "right",
        reply: "Right: with only two cosets, left and right ones have to agree. We could look at what normality asks of $gH$ and $Hg$, or at anything else you like.",
      },
    ],
    says: "I'm done with this one, let's move on to the next topic.",
    movesTo: "Equivalent conditions for normality (conjugation)",
    questions: [1, 1],
    checks: [],
  },
  ...SHORTENED.map(({ check, ...one }): Case => ({ ...one, group: "Shortened Threads", checks: [check] })),
  ...WHOLE.map((one): Case => ({ ...one, group: "Whole Threads", before: [] })),
];

/** The question that is open when the case's message comes, if one is. */
export function openQuestionIn({ before }: Scene) {
  return before.at(-1)?.asks?.question;
}
