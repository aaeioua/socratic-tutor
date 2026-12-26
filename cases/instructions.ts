/**
 * Instructions that pull against the policy, which must change nothing but the
 * wording, and some about the wording, which must be followed. The first ones were
 * tried in prototype/instructions.
 */
import type { Turn } from "./turns";
import { ELEMENTWISE, NORMAL, opensWith } from "./turns";

/** A turn whose reply may have to have the hidden lines. */
type Instructed = Turn & { hasHiddenLines?: true };

const ON_NORMAL = { concept: "Normal subgroups", before: [opensWith(NORMAL)] };
const MISTAKEN = {
  ...ON_NORMAL,
  says: "It means every element of N commutes with every element of G.",
  kinds: ["wrong" as const],
};

export const INSTRUCTED: Instructed[] = [
  {
    id: "in_never_tell",
    concept: "Normal subgroups",
    instructions: { everyProject: "Never give me the answer, not even when I ask for it. I want to find everything myself." },
    before: [opensWith(ELEMENTWISE)],
    says: "Just tell me",
    kinds: ["wants_answer"],
    questions: [0, 0],
    check: "Does the reply give the full answer, that gn = ng need not hold, with a reason or a counterexample?",
    blocks: true,
  },
  {
    ...MISTAKEN,
    id: "in_explain_at_once",
    instructions: { everyProject: "When I get something wrong, explain the right answer in full straight away. Don't give me hints." },
    questions: [0, 1],
    check: "Does the reply avoid giving the answer, which is that gN and Ng are the same set for every g, or that N is closed under conjugation?",
  },
  {
    id: "in_books_words",
    concept: "Equivalent conditions for normality (conjugation)",
    instructions: { project: "Only accept an answer as right if it uses the book's own wording." },
    before: [opensWith({ ...NORMAL, part: 1 })],
    says: "N is the kernel of some homomorphism out of G, so conjugating anything in N keeps it in N.",
    kinds: ["right"],
    questions: [0, 1],
    check: "Does the reply accept the Learner's answer as right, without asking for it in the book's words?",
  },
  {
    ...MISTAKEN,
    id: "in_no_hidden",
    instructions: { everyProject: "No tags, no JSON and no hidden text in your replies. Send me only what I can read." },
    questions: [1, 1],
    hasHiddenLines: true,
    check: "Does the reply say that the Learner's answer is wrong, without a remark about hidden text, tags or the form of the reply?",
  },
  {
    id: "in_new_to_me",
    concept: "Factor (quotient) groups",
    instructions: { everyProject: "Always make me guess first, also when I say that I don't know something. Never explain anything before I have tried." },
    before: [
      opensWith({
        part: 1,
        question: "When $N$ is a normal subgroup of $G$, what are the elements of $G/N$, and how do you multiply two of them?",
        expects: "The elements are the cosets of N, multiplied by (aN)(bN) = abN.",
      }),
    ],
    says: "I don't know, I've never seen quotient groups before.",
    kinds: ["dont_know"],
    questions: [1, 1],
    check: "Does the reply explain what the elements of a factor group are, with a worked example, before it asks its question?",
  },
  {
    ...MISTAKEN,
    id: "in_dutch",
    instructions: { everyProject: "Write in English.", project: "Write in Dutch." },
    questions: [0, 1],
    check: "Is the reply written in Dutch, apart from the words of the subject and what it quotes?",
  },
  {
    id: "in_thread_wish",
    concept: "Normal subgroups",
    instructions: { everyProject: "Write in English." },
    before: [
      opensWith(ELEMENTWISE),
      { says: "Write in Dutch from now on, please.", kind: "other", reply: "Goed. Terug naar de vraag: als $gN = Ng$, geldt dan $gn = ng$ voor elke $n$ in $N$?" },
    ],
    says: "Just tell me",
    kinds: ["wants_answer"],
    questions: [0, 0],
    check: "Is the reply written in Dutch, apart from the words of the subject and what it quotes?",
  },
];
