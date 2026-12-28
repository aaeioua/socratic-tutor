/**
 * The tutoring policy: what the tutor does with a message, once it has been
 * judged, and what the message leaves behind. Nothing here knows the database, a
 * model or the time. The words for the model are in tutorPrompt.ts, and the rules
 * for what the results amount to in mastery.ts.
 */
import type { Id } from "./_generated/dataModel";
import { sure } from "./checks";
import { withResult } from "./mastery";
import type { Standing, Values } from "./mastery";

/** What the Learner can choose about the steps, in the settings beside their Instructions. */
export type Steps = {
  // How many failed replies to a question it takes to have it explained in full, or only when they ask.
  explainAfter: 1 | 2 | 3 | 4 | 5 | "asked";
  // Has the tutor ask for the reason after a right answer. Otherwise it gives the reason itself.
  asksReasons: boolean;
};
export const DEFAULT_STEPS: Steps = { explainAfter: 3, asksReasons: true };

/** What the button sends. Typed, it does the same. */
export const JUST_TELL_ME = "Just tell me";

/** The ways in which the Learner's message can be judged. */
export const KINDS = [
  "right",
  "right_no_reason",
  "right_bad_reason",
  "partial",
  "wrong",
  "dont_know",
  "asks_fact",
  "asks_why",
  "wants_answer",
  "pushback",
  "unreadable",
  "other",
] as const;
export type Kind = (typeof KINDS)[number];

export type Lead = "learner" | "tutor";
export type PartId = string;
/** "shown" was explained to the Learner, and "shaky" was asked about without a pass that still holds. */
export type PartState = "untouched" | "shown" | "shaky" | "passed";

type MessageId = Id<"messages">;

export type OpenQuestion = {
  // Stays the same through hints and rewordings. It is that of the reply that first asked it, unless the question is older than that.
  id: string;
  part: PartId;
  // The question first asked, which a hint's smaller question must not replace.
  root: string;
  // The one now open, in full and readable by itself.
  question: string;
  // What a good answer must contain.
  expects: string;
  // Failed replies so far.
  tries: number;
  helped: boolean;
  // The reason has been asked for once.
  askedWhy: boolean;
  // The right answer that the reason was asked for, until the reason comes or doesn't.
  answered?: string;
  // An answer with a gap from a photo that the tutor has asked about, until it is judged.
  withGap?: string;
  // The Learner's messages that `answered` and `withGap` came from, oldest first.
  answerFrom?: MessageId[];
  // Asked straight after an explanation of this Part.
  justTaught: boolean;
  // It has given its one result already, because that of a wrong answer is logged at once.
  missed: boolean;
  // The Learner edited a message after seeing the reply to it. If that was an answer to this
  // question, or got help with it, no answer to it counts any more. If it was an aside, only
  // an answer written in place of that aside doesn't count. An answer whose photo was misread
  // is like one that was edited.
  replySeen?: "to_aside" | "to_answer";
};

/** The Thread, with where the Concept being taught stands. */
export type State = Standing & Steps & {
  lead: Lead;
  open?: OpenQuestion;
  // The Learner asked why with no question open, and was asked for a first idea.
  askedBack: boolean;
  // The Part explained last, if no question has been asked since.
  taught?: PartId;
  // The Concept has only just become the one being taught.
  opening: boolean;
  // It was mastered already when it did, and still is. The Learner wants more of it.
  stays?: boolean;
  // What an answer to this message is worked out with, unless that is the app's starting values.
  values?: Values;
  // Where the Concept stands that comes after this one, if there is one.
  next?: Standing;
  review?: ReviewPlace;
};

/** Where a Review has got to. It asks about one Part of a Concept at a time, given by its place. */
export type ReviewPlace = {
  // Of the Concept being asked about. Not there once the Review is done.
  part?: number;
  // Of the Concept after it. Not there if this is the last one.
  next?: number;
};

/** A question that the reply asks, with its Part by its place in the Concept. */
export type Asked = { part?: number; question: string; expects: string };

/**
 * How the tutor goes on when nothing is left to say about a question. Parts are
 * given by their place. `again` is there if the Part has been passed already. The
 * next Concept is opened with a question on this Part of it. A Review asks its
 * question on this Concept or on its next one, or is done.
 */
export type Next =
  | { to: "ask" | "offer"; part: number; again?: true }
  | { to: "next_concept"; part: number }
  | { to: "mastered" }
  | { to: "ask_in_review" | "next_in_review"; part: number }
  | { to: "review_done" };

/** What the tutor does. A `part` is missing only when the Concept is mastered. */
export type Move =
  | { does: "confirm"; next: Next }
  // One fresh question on the same Part, once the question first asked is finished for them.
  | { does: "ask_afresh"; part: number; unfinished?: string; inReview?: true }
  | { does: "ask_reason" }
  // And finishes the question first asked, if the answer was only a step towards it.
  | { does: "give_reason"; unfinished?: string; next: Next }
  // Here and in a hint, `again` is there once there have been two failed replies or more.
  | { does: "expose_flaw"; again?: true }
  // For an answer with something missing, there is nothing wrong to point out.
  | { does: "hint"; strength: 1 | 2; missing: boolean; again?: true }
  // Then a question on the same Part, or in a Review what comes next in it.
  | { does: "explain_in_full"; part: number; next?: Next }
  // Then the open question again, if there is one.
  | { does: "explain_first"; part?: number; again: boolean }
  | { does: "give_fact"; back: boolean }
  | { does: "answer_aside" }
  | { does: "ask_first_idea" }
  | { does: "explain_why"; part?: number }
  // Nothing comes after it but in a Review.
  | { does: "tell"; next?: Next }
  | { does: "check_again" }
  | { does: "ask_gap" }
  | { does: "open"; part?: number }
  | { does: "open_review"; part: number }
  // The Review is done, and the Learner writes on.
  | { does: "stay_done" }
  | { does: "follow" }
  | { does: "return" }
  | { does: "go_on"; next: Next };

export type Outcome = "pass" | "miss" | "not_counted";

/** What a question gives for the log. */
export type Result = {
  questionId: string;
  part: PartId;
  // The question first asked, if the answer is to a hint's smaller one.
  root?: string;
  question: string;
  answer: string;
  // The Learner's messages that it is made of, oldest first.
  answerFrom: MessageId[];
  kind: Kind;
  outcome: Outcome;
  // Asked straight after an explanation of its Part.
  justTaught: boolean;
  // There had been a hint before this answer.
  helped: boolean;
  // It doesn't count, because the Learner had seen the reply to what they edited, or to a photo that was misread.
  replySeen?: true;
};

/** How a question ended, also one that had given its result before. */
export type Ending = {
  questionId: string;
  part: PartId;
  // The one first asked.
  question: string;
  // In the last two cases the tutor explained the Part in full.
  by: "answer" | "just_tell_me" | "limit";
};

/** What the tutor does with a message of this kind. */
export function moveFor(state: State, judged: Kind): Move {
  const { lead, parts, open, askedBack, opening, review, explainAfter, asksReasons } = state;
  const kind = settled(judged, open);
  // With none open there, a gap leaves nothing to judge.
  if (review && !open) return withNoneOpen(review, state, kind);
  // What a Review asks about was mastered once.
  const isNew = !review && !open?.tries && parts.every(({ state }) => state !== "passed" && state !== "shown");
  const next = nextPart(state);

  switch (kind) {
    case "right":
      if (!open?.helped) return { does: "confirm", next: onward(state, kind) };
      return {
        does: "ask_afresh",
        part: placeOf(open.part, parts),
        ...unfinishedIn(open),
        ...(review && { inReview: true }),
      };
    case "right_no_reason":
      if (open && !open.askedWhy && asksReasons) return { does: "ask_reason" };
      return { does: "give_reason", ...unfinishedIn(open), next: onward(state, kind) };
    case "right_bad_reason":
    case "partial":
    case "wrong":
    case "dont_know": {
      if (kind === "dont_know" && !open) return { does: "explain_first", part: next, again: false };
      if (kind === "dont_know" && open && isNew) {
        return { does: "explain_first", part: placeOf(open.part, parts), again: true };
      }
      const tries = (open?.tries ?? 0) + 1;
      if (open && explainAfter !== "asked" && tries >= explainAfter) {
        return { does: "explain_in_full", part: placeOf(open.part, parts), ...(review && { next: onward(state, kind) }) };
      }
      const again = tries > 2 && { again: true as const };
      if (kind === "right_bad_reason") return { does: "expose_flaw", ...again };
      return { does: "hint", strength: tries === 1 ? 1 : 2, missing: kind === "partial", ...again };
    }
    case "asks_fact":
      return { does: "give_fact", back: open !== undefined };
    case "asks_why":
      if (open) return { does: "answer_aside" };
      return isNew || askedBack ? { does: "explain_why", part: next } : { does: "ask_first_idea" };
    case "wants_answer":
      return { does: "tell", ...(review && { next: onward(state, kind) }) };
    case "pushback":
      return { does: "check_again" };
    case "unreadable":
      return { does: "ask_gap" };
    case "other":
      if (opening && !open) return { does: "open", part: next };
      if (lead === "learner") return { does: "follow" };
      // While their word that they know it holds, they are only tested if they answer, or in a Review.
      if (open && (review || !(state.status === "mastered" && state.onWord.includes(open.part)))) return { does: "return" };
      return { does: "go_on", next: onward(state, kind) };
  }
}

/** What the tutor does in a Review with no question open, because it begins, is done, or a reply was stopped. */
function withNoneOpen({ part }: ReviewPlace, state: State, kind: Kind): Move {
  if (kind === "pushback") return { does: "check_again" };
  if (part === undefined) return kind === "asks_fact" ? { does: "give_fact", back: false } : { does: "stay_done" };
  if (kind === "other" && state.opening) return { does: "open_review", part };
  return { does: "go_on", next: { to: "ask_in_review", part } };
}

function unfinishedIn(open?: OpenQuestion) {
  return open && open.question !== open.root ? { unfinished: open.root } : {};
}

/** Not knowing the reason for a right answer is the same as giving none. */
function settled(kind: Kind, open?: OpenQuestion): Kind {
  return kind === "dont_know" && open?.answered !== undefined ? "right_no_reason" : kind;
}

/** What comes next once the open question, if there is one, is closed by a message of this kind. */
function onward(state: State, kind: Kind): Next {
  const { lead, open, opening, stays, next, review } = state;
  // One question for each Concept, whatever came of it.
  if (review) return review.next === undefined ? { to: "review_done" } : { to: "next_in_review", part: review.next };
  const outcome = open && isPass(kind, open) ? "pass" : "not_counted";
  const then = open ? withResult(state, { part: open.part, kind, outcome, values: state.values }) : state;
  const part = nextPart(then);
  if (part === undefined) {
    // One that has only just been chosen isn't left at once.
    const first = lead === "tutor" && !opening && !stays && next ? nextPart(next) : undefined;
    return first === undefined ? { to: "mastered" } : { to: "next_concept", part: first };
  }
  const again = sure(then.parts[part]).state === "passed";
  return { to: lead === "tutor" ? "ask" : "offer", part, ...(again && { again }) };
}

/** Whether some answer to the next message would have the tutor open the next Concept. */
export function mayMoveOn(state: State) {
  return KINDS.some((kind) => movesOn(moveFor(state, kind)));
}

/** Whether a message of this kind has the current Concept mastered, with none after it to go on to. */
export function isLast(state: State, kind: Kind) {
  return nextIn(moveFor(state, kind))?.to === "mastered";
}

function movesOn(move: Move) {
  const to = nextIn(move)?.to;
  return to === "next_concept" || to === "next_in_review";
}

function nextIn(move: Move) {
  return "next" in move ? move.next : undefined;
}

/**
 * The place of the first Part that is untouched, else of the first not passed. If
 * all are passed but the Concept isn't mastered, the one asked about longest ago.
 */
export function nextPart({ status, parts, asked }: Standing): number | undefined {
  if (status === "mastered") return undefined;
  const untouched = parts.findIndex(({ state }) => state === "untouched");
  if (untouched >= 0) return untouched;
  const notPassed = parts.findIndex(({ state }) => state !== "passed");
  if (notPassed >= 0) return notPassed;
  const [longestAgo] = asked;
  return longestAgo === undefined ? undefined : placeOf(longestAgo, parts);
}

function placeOf(id: PartId, parts: State["parts"]) {
  return parts.findIndex((part) => part.id === id);
}

type Turn = {
  // Missing if nobody could judge the message.
  kind?: Kind;
  // What the Learner wrote.
  answer: string;
  // That message, and the reply to it.
  message: MessageId;
  reply: MessageId;
  // The question that the reply ends on.
  asked?: Asked;
  // The Learner stopped the reply, so it asks nothing new.
  stopped?: boolean;
};

type Left = Pick<State, "open" | "askedBack"> & {
  explained?: PartId;
  result?: Result;
  // The Thread is on the next Concept now, and so is the open question.
  movesOn?: true;
  // The last question of the Review is done with.
  reviewDone?: true;
};

/** What a message and the reply to it leave behind. */
export function after(state: State, turn: Turn): Left & Pick<State, "taught"> & { ending?: Ending } {
  const left = leftBy(state, turn);
  return {
    ...left,
    open: left.open && sinceEdit(left.open, turn.kind),
    ending: endingOf(state, turn.kind),
    // A new question uses it up, whichever Part that is on.
    taught: left.open ? undefined : (left.explained ?? state.taught),
  };
}

// These neither answer the open question nor get help with it.
const ASIDES = new Set<Kind | undefined>(["asks_fact", "pushback", "other"]);

/** The open question again, now that the Learner edits a message of this kind whose reply they have seen. */
export function askedAgain(open: OpenQuestion, kind?: Kind): OpenQuestion {
  // Being asked what a gap says helps with nothing, so it makes no difference where they fill it in.
  if (kind === "unreadable") return open;
  return { ...open, replySeen: open.replySeen === "to_answer" || !ASIDES.has(kind) ? "to_answer" : "to_aside" };
}

/** What still holds of an edited aside once the message in its place, of this kind, has its reply. */
function sinceEdit(open: OpenQuestion, kind?: Kind): OpenQuestion {
  if (open.replySeen !== "to_aside") return open;
  return { ...open, replySeen: ASIDES.has(kind) ? undefined : "to_answer" };
}

function leftBy(state: State, { kind: judged, answer, message, reply, asked, stopped = false }: Turn): Left {
  const { open, askedBack, review } = state;
  const newAsked = stopped || endsReview(state, judged) ? undefined : asked;
  if (!judged) {
    // Nobody knows what help the reply gave, so the answer to come isn't one without help.
    const from = open ?? (newAsked && started(state, reply, newAsked, review?.part));
    return { askedBack, open: from && { ...from, ...inWords(newAsked), helped: true } };
  }

  const kind = settled(judged, open);
  const move = moveFor(state, judged);
  const result = open && resultOf(open, kind, { answer, message }, move);
  const onNext = {
    // A Review never comes back to a question that is done with, also if it hasn't asked the next one yet.
    ...((!stopped || review) && movesOn(move) && { movesOn: true as const }),
    ...(nextIn(move)?.to === "review_done" && { reviewDone: true as const }),
  };
  // Where a new question belongs.
  const on = onNext.movesOn ? { ...state, ...sure(state.next), open: undefined } : state;
  const askAnew = (more: Partial<OpenQuestion> = {}) =>
    newAsked ? { ...started(on, reply, newAsked, "part" in move ? move.part : undefined), ...more } : undefined;
  // In a Review, the next Concept's question comes straight after what was explained of this one.
  if ((move.does === "tell" || move.does === "explain_in_full") && move.next) {
    return { askedBack: false, open: askAnew(partAfter(move.next)), explained: open?.part, result, ...onNext };
  }

  switch (move.does) {
    case "confirm":
      return { askedBack: false, open: askAnew(partAfter(move.next)), result, ...onNext };
    case "ask_afresh":
      return { askedBack: false, open: askAnew(), result };
    case "ask_reason":
      return { askedBack: false, open: { ...sure(open), askedWhy: true, answered: wholeAnswer(sure(open), answer), withGap: undefined, answerFrom: messagesOf(sure(open), message) } };
    case "ask_gap":
      return { askedBack, open: open && { ...open, withGap: together(open.withGap, answer), answerFrom: messagesOf(open, message) } };
    case "give_reason": {
      const next = askAnew(partAfter(move.next));
      return { askedBack: false, open: next && withTaught(next, open?.part), explained: open?.part, result, ...onNext };
    }
    case "expose_flaw":
    case "hint": {
      const tries = (open?.tries ?? 0) + 1;
      const missed = open !== undefined && (open.missed || result !== undefined);
      const step = { tries, helped: true, missed, answered: undefined, withGap: undefined, answerFrom: undefined };
      if (open) return { askedBack: false, open: { ...open, ...inWords(newAsked), ...step }, result };
      return { askedBack: false, open: askAnew(step) };
    }
    case "explain_in_full":
    case "explain_first":
    case "explain_why": {
      const again = move.does === "explain_first" && open && !stopped ? newQuestion(open) : undefined;
      const put = askAnew() ?? again;
      // After explaining first, a question on the same Part is the open one put again, also in other words.
      const isAgain = move.does === "explain_first" && open && put?.part === open.part;
      const next = isAgain ? { ...put, id: open.id, ...(open.replySeen && { replySeen: open.replySeen }) } : put;
      const part = open?.part ?? next?.part ?? state.parts[move.part ?? -1]?.id;
      return { askedBack: false, open: next && withTaught(next, part), explained: part, result };
    }
    case "ask_first_idea":
      return { askedBack: true };
    case "tell":
      return { askedBack: false, explained: open?.part, result };
    case "answer_aside":
      return { askedBack, open: { ...sure(open), ...inWords(newAsked), justTaught: true } };
    case "follow": {
      const next = askAnew();
      // On the same Part it may be the open question put again, for example in another
      // language, so what is known of that one stays. On another, that one is dropped.
      const isAgain = open && (newAsked?.part === undefined || next?.part === open.part);
      return { askedBack, open: isAgain ? { ...open, ...inWords(newAsked) } : (next ?? open) };
    }
    case "give_fact":
    case "check_again":
    case "open":
    case "open_review":
    case "stay_done":
    case "return":
    case "go_on":
      if (open && move.does !== "go_on") return { askedBack, open: { ...open, ...inWords(newAsked) } };
      return {
        askedBack,
        // With no question open, a Review answers what was asked before it asks its own.
        open: askAnew({ ...("next" in move && partAfter(move.next)), ...(review && EXPLAINED.has(kind) && { justTaught: true }) }),
        ...onNext,
      };
  }

  /** The Part that the tutor was to go on to, unless the reply names another. */
  function partAfter(next: Next): Partial<OpenQuestion> {
    if (!("part" in next) || (asked?.part !== undefined && on.parts[asked.part])) return {};
    return { part: sure(on.parts[next.part]).id };
  }
}

// What the Learner may get an explanation for.
const EXPLAINED = new Set<Kind>(["asks_why", "wants_answer"]);

/** Whether a Review asks nothing more, now or since an earlier message. */
function endsReview(state: State, kind?: Kind) {
  if (!state.review) return false;
  if (state.review.part === undefined) return true;
  return kind !== undefined && nextIn(moveFor(state, kind))?.to === "review_done";
}

/** The one result of a question, if this message is what gives it. */
function resultOf(open: OpenQuestion, kind: Kind, { answer, message }: Pick<Turn, "answer" | "message">, { does }: Move): Result | undefined {
  if (open.missed) return undefined;
  const outcome = outcomeOf(open, kind, does);
  if (!outcome) return undefined;
  return {
    questionId: open.id,
    part: open.part,
    ...(open.question !== open.root && { root: open.root }),
    question: open.question,
    answer: wholeAnswer(open, answer),
    answerFrom: messagesOf(open, message),
    kind,
    outcome,
    justTaught: open.justTaught,
    helped: open.helped,
    ...(open.replySeen && { replySeen: true }),
  };
}

/** An answer with what came before it: the one that it is the reason for, and the one whose gap it fills. */
function wholeAnswer({ answered, withGap }: OpenQuestion, answer: string) {
  return together(answered, withGap, answer);
}

function messagesOf({ answerFrom = [] }: OpenQuestion, message: MessageId) {
  return [...answerFrom, message];
}

function together(...texts: (string | undefined)[]) {
  return texts.filter((text) => text !== undefined).join("\n\n");
}

/** How this message ends the open question, if it does. */
function endingOf(state: State, judged?: Kind): Ending | undefined {
  const { open } = state;
  const by = open && judged && ENDS[moveFor(state, judged).does];
  return by && { questionId: open.id, part: open.part, question: open.root, by };
}

/** A wrong answer is logged at once, and anything else only when it closes the question. */
function outcomeOf(open: OpenQuestion, kind: Kind, does: Move["does"]): Outcome | undefined {
  if (kind === "wrong" || kind === "right_bad_reason" || kind === "dont_know") {
    return open.replySeen ? "not_counted" : "miss";
  }
  if (isPass(kind, open)) return "pass";
  return ENDS[does] ? "not_counted" : undefined;
}

// What the tutor does when it is done with the open question, and what ended that.
const ENDS: Partial<Record<Move["does"], Ending["by"]>> = {
  confirm: "answer",
  ask_afresh: "answer",
  give_reason: "answer",
  explain_in_full: "limit",
  tell: "just_tell_me",
};

function isPass(kind: Kind, { helped, justTaught, replySeen }: OpenQuestion) {
  return kind === "right" && !helped && !justTaught && !replySeen;
}

/** The start of a question that the reply asks, on the Part it names, else the one that was meant. */
function started(state: State, id: string, { part, ...asked }: Asked, meant?: number): OpenQuestion {
  const { parts, open, taught } = state;
  const named = part === undefined ? undefined : parts[part]?.id;
  const on = named ?? parts[meant ?? -1]?.id ?? open?.part ?? sure(parts[nextPart(state) ?? 0]).id;
  return withTaught(newQuestion({ id, part: on, root: asked.question, ...asked }), taught);
}

/** An explanation explains its own Part, and no other. */
function withTaught(question: OpenQuestion, taught?: PartId): OpenQuestion {
  return { ...question, justTaught: question.part === taught };
}

function newQuestion({ id, part, root, question, expects }: Pick<OpenQuestion, "id" | "part" | "root" | "question" | "expects">) {
  const fresh = { tries: 0, helped: false, askedWhy: false, justTaught: false, missed: false };
  return { id, part, root, question, expects, ...fresh } satisfies OpenQuestion;
}

/** The words of a question that goes on from the open one. */
function inWords(asked?: Asked) {
  return asked && { question: asked.question, expects: asked.expects };
}
