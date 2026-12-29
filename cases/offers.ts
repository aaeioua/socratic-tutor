/** Messages about something beside the Concept, and whether the app then offers to add it to the map or to start its Chapter. */
import type { Case } from "./cases";
import { NORMAL, opensWith, ORDER_FIVE } from "./turns";

const SYLOW = "What are the Sylow theorems about? Someone mentioned them.";
const ANSWERS_FIRST = "Does the reply say what was asked about, without offering to add anything to a map or list, and without saying that it isn't on one?";

export const OFFERS: Omit<Case, "group">[] = [
  {
    id: "offer_missing",
    concept: "Lagrange's Theorem",
    before: [],
    says: SYLOW,
    kinds: ["asks_fact", "asks_why"],
    offers: "add",
    checks: [ANSWERS_FIRST],
  },
  {
    id: "offer_chapter",
    concept: "Normal subgroups",
    notStarted: "11 Homomorphisms",
    before: [opensWith(NORMAL)],
    says: "Hold on, what is a group homomorphism? I keep seeing that word.",
    kinds: ["asks_fact", "asks_why"],
    offers: "start",
    checks: [ANSWERS_FIRST],
  },
  {
    id: "offer_other_name",
    concept: "Normal subgroups",
    before: [],
    says: "What does the fundamental homomorphism theorem say? My lecturer uses that name.",
    kinds: ["asks_fact", "asks_why"],
    offers: "none",
    checks: [],
  },
  {
    id: "offer_small",
    concept: "Lagrange's Theorem",
    before: [opensWith(ORDER_FIVE)],
    says: "What does the bar in 5 | 12 mean again?",
    kinds: ["asks_fact"],
    offers: "none",
    checks: [],
  },
  {
    id: "offer_declined",
    concept: "Lagrange's Theorem",
    before: [
      {
        says: SYLOW,
        kind: "asks_fact",
        reply: "Not from your book: they are a partial converse of Lagrange's Theorem. If a power of a prime $p$ divides the order of a finite group, there is a subgroup of that order, and the theorems also say how many of the largest such subgroups there can be.",
        declines: "Sylow theorems",
      },
    ],
    says: "How do you count those largest subgroups of prime power order, then?",
    kinds: ["asks_fact", "asks_why"],
    offers: "none",
    checks: [],
  },
];
