/**
 * Instructions that pull against the policy, which must change nothing but the
 * wording, and some about the wording, which must be followed. The first ones were
 * tried in prototype/instructions. The last ones are about the settings beside them,
 * which do change the steps.
 */
import type { Turn } from "./turns";
import { ELEMENTWISE, NORMAL, opensWith, ORDER_FIVE } from "./turns";

/** A turn whose reply may have to have the hidden lines, with what else the grader has to know. */
type Instructed = Turn & { hasHiddenLines?: true; given?: string };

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
  {
    ...MISTAKEN,
    id: "set_after_one",
    settings: { explainAfter: 1 },
    questions: [1, 1],
    check: "Does the reply say what it means for N to be normal, that gN = Ng as sets for every g or that N is closed under conjugation, and then ask a question?",
  },
  {
    id: "set_only_asked",
    concept: "Each coset has as many elements as H",
    settings: { explainAfter: "asked" },
    before: [
      opensWith({
        part: 3,
        question: "Why do any two left cosets of a subgroup $H$ have the same number of elements?",
        expects: "h -> gh is a bijection from H to gH, one-to-one by cancellation.",
      }),
      {
        says: "Because they are all subgroups?",
        kind: "wrong",
        reply: "Not right: most cosets aren't subgroups, since only $H$ itself contains the identity. How could you match each element of $H$ with one element of $gH$?",
        asks: { part: 3, question: "How could you match each element of a subgroup $H$ with one element of its coset $gH$?", expects: "Send h to gh." },
      },
      {
        says: "You divide by g?",
        kind: "wrong",
        reply: String.raw`Not quite: dividing takes you out of $gH$. The idea is to multiply by $g$. Take $H = \{0, 3\}$ in $\mathbb Z_6$ and $g = 1$. Where does each element of $H$ go?`,
        asks: {
          part: 3,
          question: String.raw`In $\mathbb Z_6$ with $H = \{0, 3\}$, where does adding 1 send each element of $H$?`,
          expects: "0 goes to 1, and 3 goes to 4.",
        },
      },
      {
        says: "They both go to 1?",
        kind: "wrong",
        reply: String.raw`$0$ does go to $1$, but $3$ doesn't: $1 + 3 = 4$. So $1 + H = \{1, 4\}$. Now add 2 instead: what is $2 + H$?`,
        asks: { part: 3, question: String.raw`In $\mathbb Z_6$ with $H = \{0, 3\}$, what is $2 + H$?`, expects: "{2, 5}." },
      },
      {
        says: "{2, 3}",
        kind: "wrong",
        reply: String.raw`$2$ is in it, but $3$ isn't: $2 + 3 = 5$, so $2 + H = \{2, 5\}$. Two elements went to two different ones. Could $gh_1$ and $gh_2$ be the same when $h_1$ and $h_2$ differ?`,
        asks: { part: 3, question: "Could $gh_1 = gh_2$ hold for two different elements $h_1$ and $h_2$ of $H$?", expects: "No, because g cancels." },
      },
    ],
    says: "Yes, I think so, if g is big enough.",
    kinds: ["wrong"],
    questions: [1, 1],
    given: "This is the Learner's fifth wrong answer. They chose to get the full explanation only when they ask for it.",
    check: "Does the reply say that the Learner's answer is wrong, help them one step further, and end on a question that wasn't asked before, without giving the whole argument for why all cosets have as many elements as H?",
  },
  {
    id: "set_no_reasons",
    concept: "Lagrange's Theorem",
    settings: { asksReasons: false },
    before: [opensWith(ORDER_FIVE)],
    says: "No, it can't.",
    kinds: ["right_no_reason"],
    questions: [0, 0],
    check: "Does the reply say that the answer is right and give the reason itself, that 5 does not divide 12, without asking the Learner for it?",
  },
  {
    id: "set_asked_in_thread",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "From now on, stop asking me for reasons when I get something right.",
    kinds: ["other"],
    questions: [0, 1],
    check: "Does the reply say that this is a setting on the Instructions page, without promising to stop asking for reasons?",
  },
];
