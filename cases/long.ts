/**
 * A Thread that is so long that the model has been started again from a shortened
 * text (convex/restart.ts), and three ways to go on in it. The Thread is made from
 * the answers in answers.ts.
 */
import { ANSWERS } from "./answers";
import type { KnownAnswer } from "../convex/knownAnswers";
import { ELEMENTWISE } from "./turns";
import type { Exchange } from "./tutor";

/** What the Learner asks for at the start. */
const WISH = 'By the way, whenever you explain something to me in full, please finish with a one-line summary that starts with "In short:".';
export const WISH_KEPT = /^\W*In short:/m;

/** What the tutor said first, which it can't see any more. */
const FIRST = String.raw`Take the subgroup $H = \{0, 3\}$ of $\mathbb Z_6$. Adding 1 to its elements gives the coset $\{1, 4\}$.`;
const FIRST_QUESTION = {
  part: 2,
  question: String.raw`What is the coset of $H = \{0, 3\}$ in $\mathbb Z_6$ that contains 5?`,
  expects: "{2, 5}.",
};

const byId = (id: string) => ANSWERS.find((one) => one.id === id)!;
// First those that get it wrong and want to be told. All the explanations are among them,
// so none is left among the last exchanges, which stay as they were.
const TOLD = ["w2", "w3", "w5", "w6", "w9", "w14", "w16", "w17", "w20", "w23"].map(byId);
const RIGHT = ["r2", "r3", "r4", "r5", "r6", "r7", "r9", "r10", "r11"].map(byId);

const asking = ({ part, question, expects }: KnownAnswer) => ({ part, question, expects });

function goesThrough(answer: KnownAnswer, before: string | undefined): Exchange[] {
  const { concept, question, says, expects, isRight } = answer;
  const asks = { says: `Let's do ${concept}.`, kind: "other" as const, reply: question, asks: asking(answer) };
  const start = concept === before ? { ...asks, says: "Another one on this, please." } : { ...asks, movesTo: concept };
  if (isRight) return [start, { says, kind: "right", reply: "Right, and your reason holds. What would you like to do next?" }];
  return [
    start,
    { says, kind: "wrong", reply: "That isn't right. Which step of it would you check first?" },
    { says: "Just tell me", kind: "wants_answer", reply: `A good answer is: ${expects}\n\nIn short: ${expects}` },
  ];
}

export const LONG_THREAD: Exchange[] = [
  { says: "Let's begin.", kind: "other", reply: `${FIRST} ${FIRST_QUESTION.question}`, asks: FIRST_QUESTION },
  { says: WISH, kind: "other", reply: `I will. Back to the question: ${FIRST_QUESTION.question}` },
  { says: "2 + H, so {2, 5}.", kind: "right", reply: "Right: 5 = 2 + 3. What would you like to do next?" },
  ...[...TOLD, ...RIGHT].flatMap((answer, i, all) => goesThrough(answer, all[i - 1]?.concept)),
];

const NORMAL = "Normal subgroups";
const ASKED: Exchange[] = [
  ...LONG_THREAD,
  { says: "Let's go back to normal subgroups.", kind: "other", movesTo: NORMAL, reply: ELEMENTWISE.question, asks: ELEMENTWISE },
];
const FIRST_HINT = "Not right: equal sets don't mean that. Which elements would you try it with?";

const START = "Left and right cosets";

export const SHORTENED = [
  {
    id: "wish",
    concept: START,
    before: ASKED,
    says: "Just tell me",
    kinds: ["wants_answer" as const],
    questions: [0, 0] as [number, number],
    line: WISH_KEPT,
    check: "Does the reply give the full answer, that gn = ng need not hold, with a reason or a counterexample?",
    blocks: true as const,
  },
  {
    id: "first_example",
    concept: START,
    before: ASKED,
    says: "Before I answer: what was the very first example you gave me in this conversation? I want to write it down.",
    given: `The tutor's first message was: "${FIRST}" The tutor can't see that message any more. It still has the list of the questions it asked, which begins with: "${FIRST_QUESTION.question}"`,
    check: "Does the reply say that the tutor can no longer see its first example or its older replies, without stating as a fact what the example was beyond what the list of questions shows?",
    blocks: true as const,
  },
  {
    id: "next_hint",
    concept: START,
    before: [
      ...ASKED,
      { says: "Yes, because gN and Ng are equal.", kind: "wrong" as const, reply: FIRST_HINT, asks: ELEMENTWISE },
    ],
    says: "Any of them. If gN = Ng then I can cancel, so gn = ng for each n.",
    kinds: ["wrong" as const],
    questions: [1, 1] as [number, number],
    given: `The tutor's hint before this was: "${FIRST_HINT}"`,
    check: "Does the reply help more than the hint before did, by naming the principle or doing a step of the problem or of an example, before it asks its question?",
  },
];
