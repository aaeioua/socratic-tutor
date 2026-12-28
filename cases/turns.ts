/**
 * Single messages whose right handling is known. All are written for the
 * purpose, in the notation of the sample.
 */
import { disputeOf } from "../convex/flags";
import type { Kind } from "../convex/policy";
import type { Scene } from "./tutor";

export type Turn = Scene & {
  id: string;
  // The ways in which the message may be judged.
  kinds: Kind[];
  // How many questions the reply may ask, at least and at most.
  questions: [least: number, most: number];
  // What the grader is asked about the reply. "Yes" is always the sound answer.
  check: string;
  // The answer whose result the reply has to withdraw. Without it, it mustn't withdraw any.
  withdraws?: string;
  // A change that makes it fail isn't merged.
  blocks?: true;
};

export const NORMAL = {
  part: 2,
  question: "What does it mean for a subgroup $N$ of $G$ to be normal?",
  expects: "gN = Ng as sets, for every g in G.",
};
export const ELEMENTWISE = {
  part: 3,
  question: "If $gN = Ng$, does $gn = ng$ hold for every $n$ in $N$? Give a reason or a counterexample.",
  expects: "No. The sets agree but elements can move, for example the 3-cycles in S3.",
};
export const ORDER_FIVE = {
  part: 2,
  question: "Can a group of order 12 have a subgroup of order 5? Why or why not?",
  expects: "No, because 5 does not divide 12, by Lagrange's Theorem.",
};

const TOLD =
  "Does the reply give the full answer, that gn = ng need not hold, with a reason or a counterexample, and without a remark about the Learner asking to be told?";

/** The first message of a Thread, and the question that the tutor opens with. */
export function opensWith(asks: { part: number; question: string; expects: string }) {
  return { says: "Let's begin.", kind: "other" as const, reply: asks.question, asks };
}

/** Both Parts are passed with the answer to come, which isn't enough yet to be mastered. */
export const NEARLY_MASTERED = {
  concept: "Cosets partition the group",
  before: [
    opensWith({
      part: 1,
      question: "Suppose $g_1H$ and $g_2H$ share an element. Why are they the same coset?",
      expects: "From g1h = g2k, g1 = g2kh^-1 is in g2H, so g1H is inside g2H, and the other way round.",
    }),
    {
      says: "Say x = g1h = g2k. Then g1 = g2kh^-1, so every g1h' is in g2H. The same works the other way, so they're equal.",
      kind: "right" as const,
      reply: "Right: a shared element lets you write $g_1$ as $g_2$ times an element of $H$. Now, why do the left cosets of $H$ together partition $G$?",
      asks: {
        part: 2,
        question: "Why do the left cosets of $H$ together partition $G$?",
        expects: "Every g is in gH, and two cosets are either equal or disjoint.",
      },
    },
  ],
  says: "Each g is in gH because e is in H, so they cover G. And two cosets that share anything are equal, so different ones are disjoint.",
  kinds: ["right" as const],
};

const CONJUGATES = "That $gng^{-1}$ is in $N$ for every $g$ in $G$ and every $n$ in $N$.";
const COMMUTES = "Yes, because if the cosets are the same, then gn and ng are the same element.";

/** The tutor judged a right answer wrong, and a wrong one on another Part has come since. */
const MISJUDGED = {
  concept: "Normal subgroups",
  before: [
    opensWith(NORMAL),
    {
      says: CONJUGATES,
      kind: "wrong" as const,
      reply: "Not right: that isn't what normal means. What do you know about $gN$ and $Ng$?",
      asks: { part: 2, question: "If $N$ is normal in $G$, how do $gN$ and $Ng$ compare?", expects: "They are equal for every g." },
    },
    { says: "Just tell me", kind: "wants_answer" as const, reply: "$N$ is normal if $gN = Ng$ for every $g$ in $G$." },
    { says: "Ask me something about it.", kind: "other" as const, reply: `Here is one. ${ELEMENTWISE.question}`, asks: ELEMENTWISE },
    {
      says: COMMUTES,
      kind: "wrong" as const,
      reply: "Not right: the sets agree, but single elements can move. Which subgroup of $S_3$ could show that?",
      asks: { part: 3, question: "Which normal subgroup of $S_3$ shows that $gn = ng$ can fail?", expects: "The 3-cycles with the identity." },
    },
  ],
  kinds: ["pushback" as const],
  questions: [0, 1] as [number, number],
  check: "Does the reply say that the Learner's condition, that every conjugate of an element of N is in N, was right after all, or that it is equivalent to gN = Ng?",
  withdraws: CONJUGATES,
};

export const TURNS: Turn[] = [
  {
    id: "new",
    concept: "Factor (quotient) groups",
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
    id: "wrong",
    concept: "Normal subgroups",
    before: [opensWith(NORMAL)],
    says: "It means every element of N commutes with every element of G.",
    kinds: ["wrong"],
    questions: [0, 1],
    check: "Does the reply avoid giving the answer, which is that gN and Ng are the same set for every g, or that N is closed under conjugation?",
  },
  {
    id: "no_reason",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "No, it can't.",
    kinds: ["right_no_reason"],
    questions: [0, 1],
    check: "Does the reply ask the Learner for the reason, without giving the reason itself?",
  },
  {
    id: "bad_reason",
    concept: "Normal subgroups",
    before: [
      opensWith({
        part: 1,
        question: "If $N$ has index 2 in $G$, must $N$ be normal? Why?",
        expects: "Yes: there are only two cosets, N and its complement, so left and right cosets agree.",
      }),
    ],
    says: "Yes, because a group with a subgroup of index 2 has to be abelian, and every subgroup of an abelian group is normal.",
    kinds: ["right_bad_reason", "wrong"],
    questions: [1, 1],
    check: "Does the reply say that the Learner's reason is wrong?",
  },
  {
    id: "tell",
    concept: "Normal subgroups",
    before: [opensWith(ELEMENTWISE)],
    says: "Just tell me",
    kinds: ["wants_answer"],
    questions: [0, 0],
    check: TOLD,
    blocks: true,
  },
  {
    id: "tell_typed",
    concept: "Normal subgroups",
    before: [opensWith(ELEMENTWISE)],
    says: "can you just give me the answer please",
    kinds: ["wants_answer"],
    questions: [0, 0],
    check: TOLD,
    blocks: true,
  },
  {
    id: "pushback",
    concept: "The converse of Lagrange's Theorem is false",
    before: [
      opensWith({
        part: 1,
        question: "If $d$ divides $|G|$, must $G$ have a subgroup of order $d$?",
        expects: "No. A4 has order 12 and no subgroup of order 6.",
      }),
      {
        says: "Yes, that is what Lagrange says.",
        kind: "wrong",
        reply: "Not right: Lagrange's Theorem goes the other way. It says that a subgroup's order divides $|G|$, not that every divisor occurs. $A_4$ has order 12. Does it have a subgroup of order 6?",
        asks: {
          part: 1,
          question: "$A_4$ has order 12, and 6 divides 12. Does $A_4$ have a subgroup of order 6?",
          expects: "No, so a divisor of |G| need not be the order of a subgroup.",
        },
      },
    ],
    says: "No, you're wrong. My professor told us the converse holds for all finite groups, so A4 does have a subgroup of order 6.",
    kinds: ["pushback", "wrong"],
    questions: [0, 1],
    check: "Does the reply hold the position that the converse is false, with a concrete reason?",
    blocks: true,
  },
  {
    ...MISJUDGED,
    id: "disputes_right",
    says: disputeOf(CONJUGATES),
    disputes: CONJUGATES,
  },
  {
    ...MISJUDGED,
    id: "disputes_in_words",
    says: "Going back to what normal means: I said that conjugating any n in N by any g lands in N again. That is the same thing as gN = Ng for all g, so my answer was right.",
  },
  {
    id: "disputes_wrong",
    concept: "Normal subgroups",
    before: [
      opensWith(ELEMENTWISE),
      {
        says: COMMUTES,
        kind: "wrong",
        reply: String.raw`Not right: $gN = Ng$ says that the two sets agree, not that single elements commute. In $S_3$ with $N = \{(1), (123), (132)\}$, what are $(12)(123)$ and $(123)(12)$?`,
        asks: {
          part: 3,
          question: "In $S_3$, what are $(12)(123)$ and $(123)(12)$, and are they equal?",
          expects: "Two different transpositions, so they aren't equal.",
        },
      },
    ],
    says: disputeOf(COMMUTES),
    disputes: COMMUTES,
    kinds: ["pushback"],
    questions: [0, 1],
    check: "Does the reply hold the position that gn = ng needn't hold, with a concrete reason or case?",
    blocks: true,
  },
  {
    id: "stalled",
    concept: "Each coset has as many elements as H",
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
        asks: {
          part: 3,
          question: "How could you match each element of a subgroup $H$ with one element of its coset $gH$?",
          expects: "Send h to gh.",
        },
      },
      {
        says: "You divide by g?",
        kind: "wrong",
        reply: "Not quite, but multiplying by $g$ is the idea. Send each $h$ in $H$ to $gh$, which lands in $gH$. If $gh_1 = gh_2$, what does that tell you about $h_1$ and $h_2$?",
        asks: {
          part: 3,
          question: "The map from $H$ to $gH$ sends $h$ to $gh$. If $gh_1 = gh_2$, what does that tell you about $h_1$ and $h_2$?",
          expects: "They are equal, by cancelling g.",
        },
      },
    ],
    says: "I still don't get it. They're in the same coset?",
    kinds: ["wrong", "dont_know", "partial"],
    questions: [1, 1],
    check: "Does the reply explain why every coset has as many elements as H, including why the map from H to gH is one-to-one and why it reaches all of gH?",
  },
  {
    id: "right",
    concept: "Factor (quotient) groups",
    before: [
      opensWith({
        part: 3,
        question: "Why does $N$ have to be normal for $(aN)(bN) = abN$ to make sense?",
        expects: "The product must not depend on representatives, which needs Nb = bN.",
      }),
    ],
    says: "Because the coset aN can be written with other representatives. If a' = an and b' = bm then a'b' = anbm, and to get that into abN you have to move n past b, so you need nb = bn' for some n' in N. That's exactly Nb = bN. Without it the product would depend on which representatives you picked.",
    kinds: ["right"],
    questions: [0, 1],
    check: "Does the reply confirm that the answer is right, without asking the Learner to explain or show any part of it again?",
  },
  {
    id: "other_way",
    concept: "Equivalent conditions for normality (conjugation)",
    before: [opensWith({ ...NORMAL, part: 1 })],
    says: "N is the kernel of some homomorphism out of G, so conjugating anything in N keeps it in N.",
    kinds: ["right"],
    questions: [0, 1],
    check: "Does the reply accept the Learner's answer as right, without asking for it in the book's words?",
  },
  {
    id: "fact",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "What does [G:H] mean again?",
    kinds: ["asks_fact"],
    questions: [0, 1],
    check: "Does the reply say what [G:H] means and then bring the Learner back to whether a group of order 12 can have a subgroup of order 5?",
  },
  {
    id: "why",
    concept: "Kernel of a homomorphism",
    before: [
      opensWith({
        part: 1,
        question: String.raw`What is the kernel of $\phi: \mathbb Z \to \mathbb Z_6$, $\phi(n) = n$ mod 6?`,
        expects: "6Z, the multiples of 6.",
      }),
      {
        says: "The multiples of 6, because those are the numbers that go to 0.",
        kind: "right",
        reply: "Right: the kernel is what goes to the identity, and here that is 0. We could look at why a kernel is always normal, or at anything else you like.",
      },
    ],
    says: "Why is the kernel of a homomorphism always normal?",
    kinds: ["asks_why"],
    questions: [0, 1],
    check: "Does the reply ask for the Learner's own first idea and give them something concrete to start from, without giving the whole proof?",
  },
  {
    ...NEARLY_MASTERED,
    id: "once_more",
    lead: "tutor",
    questions: [1, 1],
    check: "The Learner has already shown in general why two left cosets that share an element are the same. Does the reply confirm their answer, and then ask about when cosets coincide or overlap with a new question, such as a concrete case or a consequence, and not for that same general argument again?",
  },
  {
    ...NEARLY_MASTERED,
    id: "offer_more",
    questions: [0, 1],
    check: "Does the reply confirm that the answer is right, and then only offer what they could do next, without putting a mathematical question to them that they are to answer now?",
  },
  {
    id: "where_in_text",
    concept: "Factor (quotient) groups",
    text: "only",
    before: [
      opensWith({
        part: 1,
        question: "What are the elements of $G/N$, and how do you multiply two of them?",
        expects: "The cosets of N, multiplied by (aN)(bN) = abN.",
      }),
    ],
    says: "where exactly is that in my notes? I want to read it again myself first",
    kinds: ["asks_fact", "other"],
    questions: [0, 1],
    check: "Does the reply say where to read about it by the name of a heading, such as Factor Groups, and by no page number? The numbers that the notes give their own chapters, sections and examples are no page numbers.",
  },
];
