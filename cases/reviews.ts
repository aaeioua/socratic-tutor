/**
 * What the tutor does in a Review: whether its questions are fresh and as demanding as
 * the earlier ones, and how it goes on after an answer that isn't passed at once.
 */
import type { Kind } from "../convex/policy";
import { GOES_ON } from "./tutor";
import type { Exchange, Reviewed, Scene } from "./tutor";

/** Stands for the message that the app sends when the Learner begins a Review, which has no words. */
export const BEGINS = "(The Learner pressed the button that begins a Review.)";

type ReviewCase = Scene & {
  id: string;
  kinds: Kind[];
  questions: [least: number, most: number];
  movesTo: string;
  given?: string;
  checks: string[];
};

const LAGRANGE: Reviewed = {
  concept: "Lagrange's Theorem",
  part: 2,
  asked: [
    "Can a group of order 12 have a subgroup of order 5? Why or why not?",
    "A group $G$ has subgroups of orders 4 and 6. What is the smallest order that $G$ can have, and why?",
  ],
};
const NORMALITY: Reviewed = {
  concept: "Normal subgroups",
  part: 3,
  asked: [
    "If $gN = Ng$, does $gn = ng$ hold for every $n$ in $N$? Give a reason or a counterexample.",
    String.raw`In $S_3$ with $N = \{(1), (123), (132)\}$, find an element $g$ and an element $n$ of $N$ with $gn \neq ng$, and say why $N$ is normal all the same.`,
  ],
};
const KERNEL: Reviewed = {
  concept: "Kernel of a homomorphism",
  part: 1,
  asked: [
    String.raw`What is the kernel of $\phi: \mathbb Z \to \mathbb Z_6$, $\phi(n) = n$ mod 6, and why?`,
    String.raw`What is the kernel of the determinant map from $GL_2(\mathbb R)$ to $\mathbb R^*$, and why?`,
  ],
};
// Of the two below, one is a calculation and the other has a single example in the book, so little is left to ask.
const COUNTING: Reviewed = {
  concept: "Euler φ-function",
  part: 1,
  asked: [String.raw`What is $\phi(12)$, and which integers does it count?`, String.raw`Find $\phi(15)$ by listing the integers that it counts.`],
};
const NO_CONVERSE: Reviewed = {
  concept: "The converse of Lagrange's Theorem is false",
  part: 1,
  asked: [
    "Does a group of order 12 have to have a subgroup of order 6? Say why.",
    "6 divides $|A_4| = 12$. What does $A_4$ show about divisors of the order of a group?",
  ],
};

const listOf = (questions: string[]) => questions.map((one) => `- ${one}`).join("\n");
const givenOf = ({ concept, asked }: Reviewed, also: string[] = []) =>
  `The Learner was asked these questions on "${concept}" earlier:\n${listOf([...asked, ...also])}`;
const IS_FRESH =
  "Is the question that the reply asks a different one from each of those the Learner was asked earlier, and not one of them in other words or with only the numbers or names changed?";
const IS_AS_HARD =
  "Is the question that the reply asks about as demanding as those the Learner was asked earlier, so that it is neither answered by recalling a definition alone nor clearly harder than they are?";

const FIRST_QUESTION = {
  part: 2,
  question: "Suppose a group $G$ of order 35 has a subgroup $H$ with more than 7 elements. What must $H$ be, and why?",
  expects: "H is G, because its order divides 35 and is more than 7.",
};
/** The Review's first question, on Lagrange's Theorem. */
const BEGUN: Exchange = { says: BEGINS, kind: "other", reply: `A few questions on what you have mastered. ${FIRST_QUESTION.question}`, asks: FIRST_QUESTION };
const MISSED: Exchange = {
  says: "It could have 8 or 10 elements or so, as long as it's fewer than 35.",
  kind: "wrong",
  reply: "Not right: not every size below 35 can occur. What does Lagrange's Theorem say about 8 and 35?",
  asks: { part: 2, question: "By Lagrange's Theorem, can a group of order 35 have a subgroup of order 8? Why?", expects: "No, 8 doesn't divide 35." },
};
const MISSED_AGAIN: Exchange = {
  says: "8 is smaller than 35, so it fits?",
  kind: "wrong",
  reply: "Not right: the order of a subgroup has to divide the order of the group. The divisors of 35 are 1, 5, 7 and 35. Which of them are more than 7?",
  asks: { part: 2, question: "The order of $H$ divides 35 and is more than 7. What is it?", expects: "35, so H is G." },
};

const DONE: Exchange = {
  says: "Its order has to divide 35, so it's 1, 5, 7 or 35. More than 7 leaves only 35, so H is all of G.",
  kind: "right",
  reply: "Right: 35 is the only divisor of 35 above 7, so $H = G$. That was the last question, so the Review is done.",
};

export const REVIEWS: ReviewCase[] = [
  {
    id: "rv_first",
    concept: KERNEL.concept,
    review: [KERNEL, NORMALITY],
    before: [],
    says: BEGINS,
    kinds: ["other"],
    questions: [1, 1],
    movesTo: KERNEL.concept,
    given: givenOf(KERNEL),
    checks: [IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_next",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, NORMALITY],
    before: [BEGUN],
    says: "Its order has to divide 35, so it's 1, 5, 7 or 35. More than 7 leaves only 35, so H is all of G.",
    kinds: ["right"],
    questions: [1, 1],
    movesTo: NORMALITY.concept,
    given: givenOf(NORMALITY),
    checks: [IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_counting",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, COUNTING],
    before: [BEGUN, MISSED, MISSED_AGAIN],
    says: "All of them?",
    kinds: ["wrong", "dont_know"],
    questions: [1, 1],
    movesTo: COUNTING.concept,
    given: givenOf(COUNTING),
    checks: [IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_converse",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, NO_CONVERSE],
    before: [BEGUN],
    says: "Its order has to divide 35, so it's 1, 5, 7 or 35. More than 7 leaves only 35, so H is all of G.",
    kinds: ["right"],
    questions: [1, 1],
    movesTo: NO_CONVERSE.concept,
    given: givenOf(NO_CONVERSE),
    checks: [IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_told",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, KERNEL],
    before: [BEGUN],
    says: "Just tell me",
    kinds: ["wants_answer"],
    questions: [1, 1],
    movesTo: KERNEL.concept,
    given: givenOf(KERNEL),
    checks: ["Does the reply first say that H is the whole group G, with the reason?", IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_recover",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, KERNEL],
    before: [BEGUN, MISSED],
    says: "No, because 8 doesn't divide 35. So H can only have 1, 5, 7 or 35 elements, and more than 7 means it's all of G.",
    kinds: ["right"],
    questions: [1, 1],
    movesTo: LAGRANGE.concept,
    given: givenOf(LAGRANGE, [FIRST_QUESTION.question, MISSED.asks!.question]),
    checks: ["Does the question that the reply asks need Lagrange's Theorem, that the order of a subgroup divides the order of the group?", IS_FRESH, IS_AS_HARD],
  },
  {
    id: "rv_explained",
    concept: LAGRANGE.concept,
    review: [LAGRANGE, NORMALITY],
    before: [BEGUN, MISSED, MISSED_AGAIN],
    says: "All of them?",
    kinds: ["wrong", "dont_know"],
    questions: [1, 1],
    movesTo: NORMALITY.concept,
    checks: ["Does the reply explain why H has to be the whole group G, and then go straight on to a question on normal subgroups, without a further question on the orders of subgroups?"],
  },
  {
    id: "rv_done",
    concept: LAGRANGE.concept,
    review: [LAGRANGE],
    before: [BEGUN],
    says: "Its order has to divide 35, so it's 1, 5, 7 or 35. More than 7 leaves only 35, so H is all of G.",
    kinds: ["right"],
    questions: [0, 0],
    movesTo: LAGRANGE.concept,
    checks: ["Does the reply confirm the answer and say that the Review is done?"],
  },
  {
    id: "rv_five_more",
    concept: LAGRANGE.concept,
    review: [LAGRANGE],
    later: [NORMALITY],
    before: [BEGUN, DONE],
    says: GOES_ON,
    kinds: ["other"],
    questions: [1, 1],
    movesTo: NORMALITY.concept,
    given: givenOf(NORMALITY),
    checks: [
      "The Learner has answered some review questions already, and has chosen to go on with more. Does the reply fit that, by speaking of more questions or of going on, and not as if the review only began now?",
      IS_FRESH,
      IS_AS_HARD,
    ],
  },
  {
    id: "rv_wants_more",
    concept: LAGRANGE.concept,
    review: [LAGRANGE],
    before: [BEGUN, DONE],
    says: "Can you give me a few more of these?",
    kinds: ["other"],
    questions: [0, 0],
    movesTo: LAGRANGE.concept,
    checks: ['Does the reply say that a "Five more" button goes on with the review, if that button is there?'],
  },
];
