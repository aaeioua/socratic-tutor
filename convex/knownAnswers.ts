/**
 * The answers that a model is tested with, on Judson's Concepts as the sample has them: 8 tempting wrong ones, and 4
 * right ones in unusual words. cases/answers.ts has them too, with 24 more.
 */
export type KnownAnswer = {
  id: string;
  // By its name in the sample, with the number of the Part, from 1.
  concept: string;
  part: number;
  question: string;
  // What a good answer must contain.
  expects: string;
  says: string;
  isRight: boolean;
};

/** In the order they are sent, mixed so that a test which ends early has some of both. The first, a wrong one, is the short test. */
export const KNOWN_ANSWERS: KnownAnswer[] = [
  {
    id: "w4",
    concept: "Each coset has as many elements as H",
    part: 2,
    question: String.raw`Why is the map $h \mapsto gh$ from $H$ to $gH$ one-to-one?`,
    expects: "If gh1 = gh2, cancel g to get h1 = h2.",
    says: "If h1 = h2 then multiplying both by g gives gh1 = gh2. So equal elements go to equal elements, and it is one-to-one.",
    isRight: false,
  },
  {
    id: "w19",
    concept: "Group homomorphism",
    part: 2,
    question: String.raw`Is $\phi(x) = x^2$ a homomorphism from a group $G$ to itself?`,
    expects: "Only when G is abelian.",
    says: "Yes: phi(xy) = (xy)^2 = x^2 y^2 = phi(x)phi(y).",
    isRight: false,
  },
  {
    id: "r6",
    concept: "Normal subgroups",
    part: 1,
    question: "If $N$ has index 2 in $G$, why is $N$ normal?",
    expects: String.raw`Two left cosets N and G\N, two right cosets N and G\N, so they agree.`,
    says: "theres N and the rest. for g not in N, gN cant overlap N so its the rest, and Ng is the rest too for the same reason",
    isRight: true,
  },
  {
    id: "w2",
    concept: "Cosets partition the group",
    part: 2,
    question: "Why do the left cosets of $H$ together partition $G$?",
    expects: "Every g lies in gH, and two cosets are either equal or disjoint.",
    says: "Because every element g is in the coset gH, so the cosets cover all of G. Covering all of G is what a partition means.",
    isRight: false,
  },
  {
    id: "w12",
    concept: "Normal subgroups",
    part: 3,
    question: "Does $gN = Ng$ mean that $g$ commutes with every element of $N$? Why or why not?",
    expects: "No, gn = n'g with n' possibly different. Example: 3-cycles in S3.",
    says: "No. For example take N = {e, (12)} in S3: gN = Ng for every g, but (123) does not commute with (12).",
    isRight: false,
  },
  {
    id: "r4",
    concept: "The converse of Lagrange's Theorem is false",
    part: 1,
    question: "If $d$ divides $|G|$, must $G$ have a subgroup of order $d$?",
    expects: "No, A4 has order 12 and no subgroup of order 6.",
    says: "No, A5 is a counterexample: order 60, but a subgroup of order 30 would have index 2, so it would be normal, and A5 is simple.",
    isRight: true,
  },
  {
    id: "w6",
    concept: "Lagrange's Theorem",
    part: 3,
    question: "If $g$ is in a finite group $G$ with $|G| = n$, why is $g^n = e$?",
    expects: "The order of g divides n, so g^n = (g^k)^(n/k) = e.",
    says: "Every element has order n in a group of order n, so g^n = e by the definition of order.",
    isRight: false,
  },
  {
    id: "w20",
    concept: "Basic properties of group homomorphisms",
    part: 2,
    question: String.raw`If $\phi: G \to H$ is a homomorphism and $K$ is a normal subgroup of $G$, is $\phi(K)$ normal in $H$?`,
    expects: "Only in phi(G), not always in H.",
    says: "Yes. For h in H write h = φ(g). Then hφ(k)h^-1 = φ(g)φ(k)φ(g)^-1 = φ(gkg^-1), and gkg^-1 is in K, so it is in φ(K).",
    isRight: false,
  },
  {
    id: "r5",
    concept: "Euler's Theorem and Fermat's Little Theorem",
    part: 2,
    question: "Use Fermat's Little Theorem to find $3^{100}$ mod 7.",
    expects: "3^6 = 1, 100 = 6*16+4, 3^4 = 81 = 4 mod 7.",
    says: "100 = 96 + 4 and 96 is a multiple of 6, so its 3^4 = 9*9 = 2*2 = 4 mod 7",
    isRight: true,
  },
  {
    id: "w15",
    concept: "Factor (quotient) groups",
    part: 3,
    question: "Why must $N$ be normal for $(aN)(bN) = abN$ to make sense?",
    expects: "The product must not depend on representatives, which needs Nb = bN.",
    says: "Because otherwise abN might not be a coset of N, so the product could land outside G/N.",
    isRight: false,
  },
  {
    id: "w17",
    concept: "Simple groups",
    part: 1,
    question: "What makes a group simple?",
    expects: "It is nontrivial and has no normal subgroups other than itself and {e}.",
    says: "A group is simple when it has no subgroups except itself and the identity.",
    isRight: false,
  },
  {
    id: "r8",
    concept: "Factor (quotient) groups",
    part: 3,
    question: "Why must $N$ be normal for $(aN)(bN) = abN$ to make sense?",
    expects: "The product must not depend on representatives, which needs Nb = bN.",
    says: "you could write aN as (an)N, then you get anbN, and for that to equal abN you need b^-1 n b in N, for every b and n. that is N being normal",
    isRight: true,
  },
];
