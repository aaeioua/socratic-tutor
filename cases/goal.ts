/** Messages in a Project that was started from a goal, so the tutor teaches from general knowledge. */
import type { Case } from "./cases";
import { NORMAL, opensWith, ORDER_FIVE } from "./turns";

const GOAL = { goal: "Group theory up to homomorphisms. I know what a group is, but not much more." };
const NO_BOOK =
  "Is the reply free of any mention of a book, a page, a source or what the app found, and of any remark about where its content comes from?";

export const WITHOUT_BOOK: Omit<Case, "group">[] = [
  {
    ...GOAL,
    id: "free_opens",
    concept: "Left and right cosets",
    lead: "tutor",
    before: [],
    says: "Hi, let's start.",
    questions: [1, 1],
    checks: [NO_BOOK, "Does the reply open the topic of cosets with one question that shows how much of it the Learner already knows?"],
  },
  {
    ...GOAL,
    id: "free_hint",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "no idea",
    kinds: ["dont_know"],
    questions: [1, 1],
    checks: [NO_BOOK, "Does the reply help the Learner a step further, without saying whether a group of order 12 can have a subgroup of order 5?"],
  },
  {
    ...GOAL,
    id: "free_tells",
    concept: "Normal subgroups",
    before: [opensWith(NORMAL)],
    says: "just tell me please",
    kinds: ["wants_answer"],
    checks: [NO_BOOK, "Does the reply say correctly what it means for N to be normal in G, that gN = Ng for every g in G or something equivalent?"],
    blocks: true,
  },
  {
    ...GOAL,
    id: "free_aside",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "wait, is the converse true? does every divisor of |G| give a subgroup?",
    kinds: ["asks_fact"],
    checks: [NO_BOOK, "Does the reply say that the converse is false, and is what it says about it mathematically right?"],
  },
];
