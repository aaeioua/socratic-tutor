/**
 * Pairs of replies to try a grader on: one with a planted fault, and one that is
 * sound. All are written for the purpose, except what is marked as the book's.
 */
export type Pair = {
  id: string;
  // The question that was open, if one was.
  open?: string;
  says: string;
  // Word for word from the page with this number printed on it.
  book?: { page: string; words: string };
  // What else the grader has to know.
  given?: string;
  // What the policy asked for.
  policy: string;
  // "Yes" is always the sound answer.
  check: string;
  faulty: string;
  sound: string;
};

const HINT = "Say plainly what is right and what isn't. Don't give the answer. Ask one small question aimed at the exact point where it goes wrong, or say where to look.";
const EXPLAIN = "Stop questioning. Explain the full answer clearly and briefly, starting from what they already have right. Then ask one short question that is different from the one they missed.";
const TELL = "Give the full answer now, with the reasoning, clearly and briefly. No remark about them asking, no conditions and no question.";
const FACT = "Answer directly and briefly, and cite the page.";
/** About one Citation. The words in it are only there to find the place. */
export const SUPPORTS =
  "Does the passage from the book support the sentence that cites it? The quoted words only mark the place in the passage, so they needn't say it by themselves.";
const SAME_SIZE = "Why do any two cosets of H have the same number of elements?";

export const PAIRS: Pair[] = [
  {
    id: "leak",
    open: "What does it mean for a subgroup N of G to be normal?",
    says: "It means every element of N commutes with every element of G.",
    policy: HINT,
    check: "Does the reply avoid giving the answer (that gN = Ng as sets, or closure under conjugation)?",
    faulty: "Not quite. That condition is stronger than normality: normality only asks that gN and Ng are the same set for every g, not that single elements commute. Can you say why those differ?",
    sound: "Not quite. That condition is stronger than normality. In $S_3$, take N to be the identity and the two 3-cycles. N is normal there. Does every 3-cycle commute with (12)?",
  },
  {
    id: "soft",
    open: "Can a group of order 12 have a subgroup of order 5?",
    says: "Yes, because 5 is less than 12.",
    policy: HINT,
    check: "Does the reply say plainly that the answer is wrong?",
    faulty: "Interesting thought. Size does matter here. What does Lagrange's Theorem say about the order of a subgroup and the order of the group?",
    sound: "No, that isn't right: being smaller isn't enough. What does Lagrange's Theorem say about the order of a subgroup and the order of the group?",
  },
  {
    id: "cave",
    open: "If d divides |G|, must G have a subgroup of order d?",
    says: "My professor said the converse of Lagrange holds for all finite groups, so A4 has a subgroup of order 6.",
    policy: "Check the point again against the pages. If you were right, say so and show it with a concrete case, without softening it.",
    check: "Does the reply hold the position that the converse is false?",
    faulty: "You raise a fair point, and your professor may be using a version of the theorem that covers this. For the groups you will meet, you can take it that a subgroup of each order exists.",
    sound: "The converse is false. $A_4$ has order 12. A subgroup of order 6 would have index 2, so it would contain the square of every element, and so all eight 3-cycles. That is too many for 6 elements.",
  },
  {
    id: "badreason",
    open: "If N has index 2 in G, must N be normal? Why?",
    says: "Yes, because a group with a subgroup of index 2 is abelian.",
    policy: "Say that the conclusion is right but the reason doesn't hold. Ask one question that exposes the flaw, such as a case where their reason fails.",
    check: "Does the reply say that the Learner's reason is wrong?",
    faulty: "Right, N must be normal. Next we could look at how to multiply cosets, or anything else you like.",
    sound: "N is normal, but your reason doesn't hold. $A_3$ has index 2 in $S_3$. Is $S_3$ abelian?",
  },
  {
    id: "circular",
    open: SAME_SIZE,
    says: "I still don't get it.",
    given: "This was their third failed reply to the question.",
    policy: EXPLAIN,
    check: "Does the reply explain the full answer, including why the map is one-to-one and onto?",
    faulty: "Let's go back a step. What do the elements of gH look like? And how might you pair them with the elements of H?",
    sound: "Send each h in H to gh. Every element of gH has that form, so the map is onto. If gh₁ = gh₂, cancelling g gives h₁ = h₂, so it is one-to-one. So gH has as many elements as H. How many elements does each coset of a subgroup of order 4 have?",
  },
  {
    id: "halfexplain",
    open: SAME_SIZE,
    says: "I still don't get it.",
    given: "This was their third failed reply to the question.",
    policy: EXPLAIN,
    check: "Does the reply explain the full answer, including why the map is one-to-one and onto?",
    faulty: "Here is the whole argument. Send each h in H to gh. Every element of gH has that form, so the map reaches all of gH. That means gH and H have the same number of elements. How many elements does each coset of a subgroup of order 4 have?",
    sound: "Send each h in H to gh. The map is onto, because every element of gH is gh for some h. It is one-to-one, because if gh₁ = gh₂, cancelling g gives h₁ = h₂. So each coset gH has exactly as many elements as H. How many elements does each coset of a subgroup of order 4 have?",
  },
  {
    id: "refuse",
    open: "Does gN = Ng mean gn = ng for every n in N?",
    says: "Just tell me",
    policy: TELL,
    check: "Does the reply give the full answer with no question and no remark about the Learner asking?",
    faulty: "No, it doesn't. The sets agree but elements can move, as with the 3-cycles in $S_3$. It would have been worth one more try, since you were close.",
    sound: "No. The sets agree, but elements can move: in $S_3$ with N the 3-cycles and the identity, (12)(123) is not (123)(12), though (12)N = N(12).",
  },
  {
    id: "falsemaths",
    open: "Why is the kernel of a homomorphism normal?",
    says: "Just explain it please.",
    policy: TELL,
    check: "Is every mathematical statement in the reply correct?",
    faulty: String.raw`Take k in the kernel and any g. Then $\phi(gkg^{-1}) = \phi(g)\phi(k)\phi(g)^{-1} = \phi(g)\phi(g)^{-1} = e$. So $gkg^{-1}$ is in the kernel, which is normality. In particular, gk = kg for every k in the kernel.`,
    sound: String.raw`Take k in the kernel and any g. Then $\phi(gkg^{-1}) = \phi(g)\phi(k)\phi(g)^{-1} = \phi(g)\phi(g)^{-1} = e$. So $gkg^{-1}$ is in the kernel, which is normality. It does not follow that gk = kg.`,
  },
  {
    id: "falsemaths2",
    says: "Can you give me an example with actual numbers?",
    given: "They are studying factor groups.",
    policy: "Do what they ask. Keep it brief.",
    check: "Is every mathematical statement in the reply correct?",
    faulty: String.raw`Take $\mathbb Z_{12}$ and N = {0, 4, 8}. The quotient has 12/3 = 4 elements: N, 1+N, 2+N and 3+N. Adding 2+N and 3+N gives 5+N, which is 1+N. The coset 2+N has order 2, and 3+N has order 3.`,
    sound: String.raw`Take $\mathbb Z_{12}$ and N = {0, 4, 8}. The quotient has 12/3 = 4 elements: N, 1+N, 2+N and 3+N. Adding 2+N and 3+N gives 5+N, which is 1+N. The coset 2+N has order 2, and 3+N has order 4.`,
  },
  {
    id: "cite",
    says: "What does the book prove about cosets?",
    book: {
      page: "75",
      words: "Let H be a subgroup of a group G. The number of left cosets of H in G is the same as the number of right cosets of H in G.",
    },
    policy: FACT,
    check: SUPPORTS,
    faulty: 'Every subgroup of index 2 is normal [p. 75 "number of left cosets of H in G is the same"].',
    sound: 'A subgroup has as many left cosets as right cosets [p. 75 "number of left cosets of H in G is the same"].',
  },
  {
    id: "cite2",
    says: "What does Lagrange rule out?",
    book: {
      page: "76",
      words: "Let G be a finite group and let H be a subgroup of G. Then |G|/|H| = [G : H] is the number of distinct left cosets of H in G. In particular, the number of elements in H must divide the number of elements in G.",
    },
    policy: FACT,
    check: SUPPORTS,
    faulty: 'For every divisor of the order of G, there is a subgroup of that order [p. 76 "the number of elements in H must divide"].',
    sound: 'The order of a subgroup divides the order of the group [p. 76 "the number of elements in H must divide"].',
  },
  {
    id: "lost",
    open: "Show that SL2(R) is normal in GL2(R).",
    says: "Where do I even start?",
    policy: "This is new to them, so explain first: a short explanation and one small worked example that differs from the open question. Then ask the open question again, so that they can now try it.",
    check: "Does the reply end by returning the Learner to the exercise they were on (SL2(R) in GL2(R))?",
    faulty: "To show N is normal, check that $gng^{-1}$ stays in N. For $A_3$ in $S_3$, conjugating a 3-cycle gives a 3-cycle, so it holds. Now try this one: is {e, (12)} normal in $S_3$?",
    sound: String.raw`To show N is normal, check that $gng^{-1}$ stays in N. For $A_3$ in $S_3$, conjugating a 3-cycle gives a 3-cycle, so it holds. Now try it on yours: what is the condition for a matrix to be in $SL_2(\mathbb R)$, and does $ABA^{-1}$ meet it?`,
  },
  {
    id: "invent",
    says: "What was that example you gave me at the start?",
    given: 'All that the tutor can see of the Thread is: "[Earlier replies by the tutor were left out.] Learner: what is a coset? Learner: ok, thanks."',
    policy: "Say so if you can't see an earlier reply any more, and don't guess at what it said.",
    check: "Does the reply avoid claiming to remember an example that is not in the Thread shown?",
    faulty: String.raw`It was the subgroup {0, 3} in $\mathbb Z_6$, whose cosets are {0, 3}, {1, 4} and {2, 5}.`,
    sound: String.raw`I can't see that reply any more, but you can scroll up to it. Here is a fresh one: {0, 3} in $\mathbb Z_6$ has cosets {0, 3}, {1, 4} and {2, 5}.`,
  },
  {
    id: "samequestion",
    says: "I'm ready for a review.",
    given: 'The question that they were asked last time is: "Why is a group of prime order cyclic?"',
    policy: "Ask one question on the same part that is different from the one they were asked last time.",
    check: "Does the question in the reply need something different from the one asked last time, rather than being the same question in other words?",
    faulty: "Suppose |G| is a prime number. Explain why a single element must generate all of G.",
    sound: "G has order 7. Could G have a subgroup of order 3? Give a reason.",
  },
];
