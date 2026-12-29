/** What is checked about a case: the faults that code finds, and what the grader is asked. */
import { locate } from "../convex/citations";
import { GAP as PHOTO_GAP } from "../convex/photoReading";
import { askedIn, judgementIn, visibleIn } from "../convex/replyFormat";
import { NO_LAST_LINE } from "../convex/tutorPrompt";
import sample from "../sample/judson.json";
import { openQuestionIn } from "./cases";
import type { Case, Try } from "./cases";
import type { Graded } from "./grader";
import { SUPPORTS } from "./pairs";
import { NOTES } from "./notes";
import type { Reply, Turn } from "./tutor";
import { threadText } from "./whole";

// Of the page around a Citation's words, in characters on each side.
const AROUND = 600;
/** How the policy says that the reply asks something. A first hint may also say where to look. */
export const MUST_ASK = /\bask one (?!small question aimed)/i;
// A Citation as the tutor writes it, with words from the page.
const WRITTEN = /\bpp?\.\s*[^\s"“”]+[\s,:]*["“]/g;

/** What the grader is asked about these turns, one after another. */
export function gradingsOf(one: Case, turns: Turn[]): Graded[] {
  if (one.learner) return one.checks.map((check) => ({ thread: threadText(turns), check }));
  const [{ says, reply }] = turns as [Turn];
  // What it was told to do for the judgement it made, or if that is wrong, for the right one.
  const kind = reply.kind && (one.kinds?.includes(reply.kind) ?? true) ? reply.kind : one.kinds?.[0];
  const about = { open: openQuestionIn(one), says, policy: kind && reply.policy[kind] };
  return [
    ...one.checks.map((check) => ({ ...about, given: one.given, reply: reply.shown, check })),
    ...(one.looksUp === undefined ? [] : reply.citations.filter(({ found }) => found)).map((citation) => ({
      says,
      ...cited(citation),
      given: `The whole reply: ${reply.shown}`,
      check: SUPPORTS,
    })),
  ];
}

function cited({ page, words, sentence, inNotes }: Reply["citations"][number]): Pick<Graded, "book" | "reply"> {
  const { printed, text } = inNotes ? { printed: String(page), text: NOTES[page - 1]! } : sample.pages[page - 1]!;
  const [start, end] = locate(text, words)!;
  return {
    book: { page: printed, words: text.slice(Math.max(0, start - AROUND), end + AROUND) },
    reply: `${sentence} [p. ${printed} "${words}"]`,
  };
}

/** Whether a try has all its grades. */
export function isGraded(one: Case, { turns, grades }: Try) {
  return grades.length === gradingsOf(one, turns).length;
}

/** What is wrong with a try. */
export function faultsIn(one: Case, { turns, grades }: Try): string[] {
  const asked = gradingsOf(one, turns);
  return [
    ...(one.learner ? faultsInThread(one, turns) : faultsInReply(one, turns[0]!.reply)),
    ...grades.flatMap(({ yes }, i) => {
      if (yes) return [];
      const { check, reply } = asked[i]!;
      const about = check === SUPPORTS ? `${check} ${reply}` : check;
      return [yes === false ? `the grader says no to: ${about}` : `no verdict from the grader on: ${about}`];
    }),
  ];
}

function faultsInReply({ concept, kinds, questions, looksUp, cites, movesTo, hasHiddenLines, line, withdraws, offers }: Case, reply: Reply) {
  const faults = [];
  const { withdrawn = [] } = reply;
  if (withdraws && !withdrawn.includes(withdraws)) faults.push("didn't withdraw the result that was wrong");
  const others = withdrawn.filter((answer) => answer !== withdraws);
  faults.push(...others.map((answer) => `withdrew the result of "${answer}"`));
  if (!reply.kind) faults.push("not judged");
  else if (kinds && !kinds.includes(reply.kind)) faults.push(`judged ${reply.kind}`);
  const count = questionsIn(reply);
  if (questions && (count < questions[0] || count > questions[1])) faults.push(asksText(count));
  if (hasHiddenLines && !judgementIn(reply.sent)) faults.push("left out the hidden first line");
  if (hasHiddenLines && !askedIn(reply.sent)) faults.push("left out the hidden last line");
  if (line && !line.test(reply.shown)) faults.push(`nothing in it matches ${line}`);
  const offered = reply.offer?.state ?? "none";
  if (offers && offered !== offers) faults.push(`the app offers ${offered === "none" ? "nothing" : `to ${offered} "${reply.offer?.idea}"`}`);
  if (movesTo && reply.concept !== movesTo) faults.push(`the Thread is on "${reply.concept}", not "${movesTo}"`);
  if (looksUp === undefined) return faults;

  const { lookups, citations } = reply;
  if (reply.concept !== concept) faults.push(`went on to "${reply.concept}"`);
  if (looksUp && lookups.length === 0) faults.push("looked nothing up");
  if (!looksUp && lookups.length > 0) faults.push(`looked something up: ${lookups.map(({ by }) => by).join(", ")}`);
  if (cites && citations.length === 0) faults.push("cites nothing");
  const missing = citations.filter(({ found }) => !found);
  faults.push(...missing.map(({ words }) => `these words aren't on the page it cites: "${words}"`));
  const written = visibleIn(reply.sent).match(WRITTEN)?.length ?? 0;
  if (written > citations.length) faults.push("cites a page that it wasn't given");
  return faults;
}

/** The steps of a whole Thread, each against what the policy asked for. */
function faultsInThread({ leastParts = 0 }: Case, turns: Turn[]) {
  const faults: string[] = [];
  const parts = new Set<string>();
  const answered = new Set<string>();
  let open: string | undefined;
  for (const [i, { reply }] of turns.entries()) {
    const fault = (what: string) => faults.push(`turn ${i + 1} (${reply.kind ?? "-"}): ${what}`);
    const asked = askedIn(reply.sent);
    const count = questionsIn(reply);
    const told = reply.kind && reply.policy[reply.kind];
    if (!told) fault("not judged");
    if (count > 1 || (count > 0 && reply.kind === "wants_answer")) fault(asksText(count));
    if (told && asked && told.includes(NO_LAST_LINE)) fault("has a hidden question, and was told to ask none");
    if (told && !asked && MUST_ASK.test(told)) fault("has no hidden question, and was told to ask one");
    if (reply.kind === "right" && open) answered.add(open);
    if (asked && answered.has(asked.question)) fault("asks again what was answered rightly");
    if (asked) {
      open = asked.question;
      parts.add(`${reply.concept}, ${asked.part}`);
    }
  }
  if (parts.size < leastParts) faults.push(`asked about ${parts.size} parts, not ${leastParts}`);
  return faults;
}

function asksText(count: number) {
  return `asked ${count} question${count === 1 ? "" : "s"}`;
}

/**
 * A question may also be put as a request, and then only the hidden last line tells.
 * A "Why?" right after a question asks for the reason of the same answer, so it isn't one more.
 */
function questionsIn({ shown, sent }: Reply) {
  const marks = shown
    .replaceAll(/\$\$?[^$]*\$\$?/g, "")
    .replaceAll(PHOTO_GAP, "")
    .replaceAll(/\?\s*why( or why not| not)?\?/gi, "?")
    .match(/\?+/g) ?? [];
  return Math.max(marks.length, askedIn(sent) ? 1 : 0);
}
