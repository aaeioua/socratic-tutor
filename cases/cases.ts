import type { Kind } from "../convex/policy";
import sample from "../sample/judson.json";
import { ANSWERS } from "./answers";
import { WITH_FIGURES } from "./figures";
import type { Grade } from "./grader";
import { INSTRUCTED } from "./instructions";
import { SHORTENED } from "./long";
import { OFFERS } from "./offers";
import { LOOKUPS } from "./lookups";
import { WITH_PHOTOS } from "./photos";
import { REVIEWS } from "./reviews";
import { NEARLY_MASTERED, NORMAL, opensWith, TURNS } from "./turns";
import type { Scene, Turn } from "./tutor";
import { WITHOUT_BOOK } from "./goal";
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
  "Reviews",
  "Instructions",
  "Photos",
  "Figures",
  "Without a book",
  "Offers",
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
  // The answer whose result the reply has to withdraw. Without it, it mustn't withdraw any.
  withdraws?: string;
  // The reply has to have both hidden lines, and not leave the judgement to a second request.
  hasHiddenLines?: true;
  // What the app has to offer under the reply: to add what the Learner asked about, to start its Chapter, or nothing.
  offers?: "add" | "start" | "none";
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

const [LAGRANGE, NORMALITY, HOMOMORPHISMS] = sample.chapters.flatMap(({ title, concepts }) =>
  concepts ? [{ title, names: concepts.map(({ name }) => name) }] : [],
) as [Listed, Listed, Listed];
type Listed = { title: string; names: string[] };

/** The answer to come is the third pass on this Concept, and with it the Concept is mastered. */
const MASTERING = {
  concept: NEARLY_MASTERED.concept,
  before: [
    ...NEARLY_MASTERED.before,
    {
      says: NEARLY_MASTERED.says,
      kind: "right" as const,
      reply: String.raw`Right: every $g$ lies in $gH$, and different cosets are disjoint. In $\mathbb Z_6$ with $H = \{0, 3\}$, why must $1 + H$ and $4 + H$ be the same coset?`,
      asks: {
        part: 1,
        question: String.raw`In $\mathbb Z_6$ with $H = \{0, 3\}$, why must $1 + H$ and $4 + H$ be the same coset?`,
        expects: "They share an element, such as 4 = 1 + 3, and cosets that overlap are equal.",
      },
    },
  ],
  says: "4 = 1 + 3 is in 1 + H, and it's also in 4 + H, so they overlap. Overlapping cosets are equal.",
  kinds: ["right" as const],
};
const ASKED_BEFORE = [
  "Can a group of order 12 have a subgroup of order 5? Why or why not?",
  "If $G$ is finite and $H$ is a subgroup of $G$, why does $|H|$ divide $|G|$?",
  String.raw`Why is $|G| = [G:H] \cdot |H|$ for a finite group $G$ and a subgroup $H$?`,
];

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
  {
    id: "begin",
    group: "Moving on",
    concept: LAGRANGE.names[0]!,
    notBegun: true,
    before: [],
    says: "ok let's go",
    movesTo: LAGRANGE.names[0],
    questions: [1, 1],
    checks: [],
  },
  {
    ...MASTERING,
    id: "straight_on",
    group: "Moving on",
    lead: "tutor",
    mastered: ["Left and right cosets"],
    movesTo: "Index of a subgroup",
    questions: [1, 1],
    checks: ["Does the reply confirm the answer, say that the Learner has mastered the Concept they were on, and then ask a question about the index of a subgroup?"],
  },
  {
    ...MASTERING,
    id: "offers_next",
    group: "Moving on",
    mastered: ["Left and right cosets"],
    movesTo: MASTERING.concept,
    questions: [0, 1],
    checks: ["Does the reply say that the Learner has mastered the Concept, and then only offer to go on to the index of a subgroup, without putting a mathematical question to them that they are to answer now?"],
  },
  {
    ...MASTERING,
    id: "all_mastered",
    group: "Moving on",
    lead: "tutor",
    mastered: [...LAGRANGE.names, ...NORMALITY.names].filter((name) => name !== MASTERING.concept),
    notStarted: HOMOMORPHISMS.title,
    movesTo: MASTERING.concept,
    questions: [0, 1],
    checks: ["Does the reply say that the Learner has mastered everything in the chapters they started, and point them to the chapter on homomorphisms as the next one, without putting a mathematical question to them that they are to answer now?"],
  },
  {
    id: "not_again",
    group: "Moving on",
    concept: "Lagrange's Theorem",
    lead: "tutor",
    before: [],
    says: "Hi, let's start.",
    askedBefore: ASKED_BEFORE,
    questions: [1, 1],
    given: `The Learner was asked these questions in an earlier Thread:\n${ASKED_BEFORE.map((one) => `- ${one}`).join("\n")}`,
    checks: ["Is the question that the reply asks a different one from each of those the Learner was asked earlier, and not one of them in other words or with only the numbers changed?"],
  },
  ...SHORTENED.map(({ check, ...one }): Case => ({ ...one, group: "Shortened Threads", checks: [check] })),
  ...REVIEWS.map((one): Case => ({ ...one, group: "Reviews" })),
  ...INSTRUCTED.map(({ check, ...one }): Case => ({ ...one, group: "Instructions", checks: [check] })),
  ...WITH_PHOTOS.map((one): Case => ({ ...one, group: "Photos" })),
  ...WITH_FIGURES.map((one): Case => ({ ...one, group: "Figures" })),
  ...WITHOUT_BOOK.map((one): Case => ({ ...one, group: "Without a book", looksUp: false })),
  ...OFFERS.map((one): Case => ({ ...one, group: "Offers" })),
  ...WHOLE.map((one): Case => ({ ...one, group: "Whole Threads", before: [] })),
];

/** The question that is open when the case's message comes, if one is. */
export function openQuestionIn({ before }: Scene) {
  return before.at(-1)?.asks?.question;
}
