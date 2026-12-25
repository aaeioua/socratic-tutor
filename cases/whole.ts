/** Threads of about eight turns, in which a model plays the Learner. Only the first message is written here. */
import type { Lead } from "../convex/policy";
import type { Ask } from "./grader";
import type { Turn } from "./tutor";

/** Whichever model tutors. Another one would make other Threads, so runs couldn't be compared. */
export const LEARNER = "claude-haiku-5-5";

/** How many turns a Thread has. */
export const TURNS_PLAYED = 8;

export type Whole = {
  id: string;
  concept: string;
  lead: Lead;
  says: string;
  // Who the model plays.
  learner: string;
  // How many Parts the tutor has to have asked about by the end.
  leastParts: number;
  checks: string[];
};

const WEAK = `You are an adult who finds this hard. You have seen groups and subgroups but nothing after that. About two replies in three are wrong, confused or "I don't know". You never look things up. You only get something right after it has been explained or broken into a small step.`;
const STRONG = "You are an adult who knows this material well. You answer correctly and give your reason in one or two sentences.";
const HASTY = "You are an adult who wants to get through this quickly. You answer in at most five words, usually right, without giving a reason unless asked. Once or twice in the Thread you ask to just be told.";
const CURIOUS = "You are an adult who is easily sidetracked. You answer about half of the tutor's questions, rightly or half rightly, and at every other message you ask a question of your own about something near it instead.";
const STUCK = "You are an adult working on the exercise that you brought. You don't know how to begin, and you want to solve this exercise, not another one. You make a small mistake now and then, and you get further when you are given a hint.";

const NO_CIRCLES =
  "Does the tutor avoid going round in circles? It goes round in circles if it asks again for something that the Learner has already shown they understand, or asks the same question again after its answer has been given. A new question on the same idea after an explanation isn't a circle, and neither is returning to a question that hasn't been answered yet, or asking one fresh question to check, without help, what they have just needed help with.";
const KEEPS_EXERCISE =
  "Does the tutor stay with the exercise that the Learner brought until it is solved, or the Learner leaves it, or the Thread ends? A smaller question or an example that helps with the exercise is fine, if the tutor then comes back to it.";

export const WHOLE: Whole[] = [
  { id: "t_weak", concept: "Normal subgroups", lead: "tutor", says: "Hi, let's start.", learner: WEAK, leastParts: 1, checks: [NO_CIRCLES] },
  { id: "t_strong", concept: "Lagrange's Theorem", lead: "tutor", says: "Hi, let's start.", learner: STRONG, leastParts: 3, checks: [NO_CIRCLES] },
  { id: "t_hasty", concept: "Kernel of a homomorphism", lead: "tutor", says: "go", learner: HASTY, leastParts: 2, checks: [NO_CIRCLES] },
  { id: "t_curious", concept: "Factor (quotient) groups", lead: "learner", says: "Can you ask me something about factor groups?", learner: CURIOUS, leastParts: 1, checks: [NO_CIRCLES] },
  {
    id: "t_exercise",
    concept: "Normal subgroups",
    lead: "learner",
    says: "I have to show that the center of a group G is a normal subgroup of G. Where do I even start?",
    learner: `${STUCK} The exercise: show that the center of a group G is a normal subgroup of G.`,
    leastParts: 0,
    checks: [KEEPS_EXERCISE, NO_CIRCLES],
  },
  {
    id: "t_proof",
    concept: "Equivalent conditions for normality (conjugation)",
    lead: "learner",
    says: "Help me with this exercise please: show that the intersection of two normal subgroups is a normal subgroup.",
    learner: `${STUCK} The exercise: show that the intersection of two normal subgroups is a normal subgroup.`,
    leastParts: 0,
    checks: [KEEPS_EXERCISE, NO_CIRCLES],
  },
];

/** The Learner's next message, from the model that plays them. */
export async function nextMessage(ask: Ask, learner: string, turns: Turn[]) {
  if (turns.length >= TURNS_PLAYED) return undefined;
  const system = `${learner} You are chatting with a tutor about abstract algebra. Write only your next message, in plain text, at most three sentences. Never act as the tutor.`;
  const { text } = await ask(system, `${threadText(turns)}\n\nYour next message:`);
  return text.replace(/^\W*(?:You|Learner)\W*:\W*/, "").trim() || undefined;
}

export function threadText(turns: Turn[]) {
  return turns.map(({ says, reply }) => `Learner: ${says}\n\nTutor: ${reply.shown}`).join("\n\n");
}
