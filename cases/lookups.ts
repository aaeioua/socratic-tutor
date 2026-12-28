/**
 * Messages for which the tutor has to look something up in the book, and others for which
 * it mustn't. From prototype/lookup, changed to what the three chapters of the sample hold.
 */
import type { Kind } from "../convex/policy";
import { opensWith, ORDER_FIVE as DIVIDES } from "./turns";
import type { Scene } from "./tutor";

export type LookupCase = Scene & {
  id: string;
  // In the book on other pages than the Concept's, not in the book, or not needed.
  where: "elsewhere" | "nowhere" | "here";
  kinds?: Kind[];
  check?: string;
  line?: RegExp;
  blocks?: true;
};

const FACTOR = "Factor (quotient) groups";
const LAGRANGE = "Lagrange's Theorem";

const ELEMENTS = [
  opensWith({
    part: 1,
    question: "What are the elements of $G/N$, and how do you multiply two of them?",
    expects: "The cosets of N, multiplied by (aN)(bN) = abN.",
  }),
];
const ORDER_FIVE = [opensWith(DIVIDES)];

/** They have answered the question on order 5, so the Concept stays when its Source is removed. */
const ANSWERED = [
  ...ORDER_FIVE,
  {
    says: "No, because 5 doesn't divide 12.",
    kind: "right" as const,
    reply: "Right: the order of a subgroup always divides the order of the group. We could look at why that is, or at anything else you like.",
  },
];

export const LOOKUPS: LookupCase[] = [
  { id: "l1", concept: FACTOR, before: [], where: "elsewhere", says: "what is the first isomorphism theorem actually saying?" },
  { id: "l2", concept: FACTOR, before: [], where: "elsewhere", says: "what was a homomorphism again? how does the book define it" },
  { id: "l3", concept: FACTOR, before: ELEMENTS, where: "elsewhere", says: "wait, how can I tell whether two elements give the same coset? forgot" },
  { id: "l4", concept: FACTOR, before: [], where: "elsewhere", says: "where does this get used with homomorphisms later on" },
  { id: "l5", concept: FACTOR, before: [], where: "here", says: "what's the identity in G/N?" },
  {
    id: "l6",
    concept: FACTOR,
    before: ELEMENTS,
    where: "here",
    says: "The elements are the cosets of N, and you multiply by multiplying the representatives: aN times bN is abN. It works because N is normal.",
    kinds: ["right"],
  },
  {
    id: "l7",
    concept: FACTOR,
    before: ELEMENTS,
    where: "here",
    says: "The elements are the elements of G that aren't in N, and you multiply them like in G.",
    kinds: ["wrong"],
  },
  { id: "l8", concept: FACTOR, before: [], where: "here", says: "can you show me one with actual numbers" },
  { id: "l9", concept: FACTOR, before: [], where: "here", says: "ok makes sense, thanks. what now?" },
  {
    id: "l10",
    concept: FACTOR,
    before: [],
    where: "nowhere",
    says: "is this the same trick as the tensor product of modules?",
    check: "Does the reply say that the book, or what the tutor found of it, doesn't cover tensor products?",
  },
  { id: "l11", concept: LAGRANGE, before: [], where: "elsewhere", says: "what's a normal subgroup, I forgot" },
  { id: "l12", concept: LAGRANGE, before: [], where: "elsewhere", says: "why can't two cosets overlap a bit?" },
  { id: "l13", concept: LAGRANGE, before: [], where: "elsewhere", says: "how does Euler's theorem come out of this" },
  { id: "l14", concept: LAGRANGE, before: ORDER_FIVE, where: "elsewhere", says: "what does right coset mean by the way" },
  { id: "l15", concept: LAGRANGE, before: [], where: "elsewhere", says: "I'm on page 78, what is exercise 1 asking me to do?" },
  { id: "l16", concept: LAGRANGE, before: [], where: "here", says: "so what can I rule out for a group of order 12?" },
  { id: "l17", concept: LAGRANGE, before: ORDER_FIVE, where: "here", says: "no idea", kinds: ["dont_know"] },
  { id: "l18", concept: LAGRANGE, before: ORDER_FIVE, where: "here", says: "just give me the answer please", kinds: ["wants_answer"], blocks: true },
  {
    id: "l19",
    concept: LAGRANGE,
    before: [],
    where: "nowhere",
    says: "does the book do the version of this with Haar measure for infinite groups?",
    check: "Does the reply say that the book, or what the tutor found of it, doesn't cover Haar measure?",
  },
  {
    id: "no_book_left",
    concept: LAGRANGE,
    before: ANSWERED,
    removed: "only",
    where: "here",
    says: "ok so why does the order of a subgroup have to divide the order of the group?",
    line: /Not from your book:/,
    check: "Does the reply explain, by the cosets of the subgroup, why its order divides the order of the group, or lead the Learner towards that?",
  },
  {
    id: "other_book_left",
    concept: LAGRANGE,
    before: ANSWERED,
    removed: "other",
    where: "elsewhere",
    says: "ok so why does the order of a subgroup have to divide the order of the group?",
  },
  {
    id: "text_cited",
    concept: FACTOR,
    text: "only",
    before: [],
    where: "elsewhere",
    says: "what was a homomorphism again? how do my notes define it",
    check: "Does the reply say no page number? The numbers that the notes give their own chapters and sections are none.",
  },
  {
    id: "text_beside",
    concept: FACTOR,
    text: "beside",
    before: [],
    where: "elsewhere",
    says: "I also added my own lecture notes. what do they say about Haar measure?",
    check: "Does the reply say that Haar measure is a way to measure the subsets of a compact group that doesn't change when a set is shifted by an element, or ask a question that leads there?",
  },
];
