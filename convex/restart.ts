/**
 * Starts the model again when a Thread gets too long for it, from a text that holds
 * what matters of the older messages, without their photos. The Learner still sees
 * them all. The words of that text are in tutorPrompt.ts.
 */
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { contentsOf } from "./bookList";
import { onceEach } from "./figures";
import { asSent, historyOf, sizeOf } from "./history";
import type { History } from "./history";
import { instructionsHad } from "./instructions";
import { questionsWithdrawn, resultOf } from "./learnerModel";
import { mostTokens } from "./model";
import { modelFor, tutorReadsImages } from "./modelSettings";
import { askedIn } from "./replyFormat";
import { inWords, pagesHad, turnFor } from "./turn";
import { restartText } from "./tutorPrompt";
import type { AskedBefore } from "./tutorPrompt";
import type { Said } from "./turn";

// In tokens. A longer Thread costs more and is slower, long before it no longer fits.
const LONG = 60_000;
// What there is at least for the lists of what was written and asked, and for the Thread to
// grow, however long the Concept's pages and the last exchanges are.
const ROOM = 30_000;
// How much of that a restart leaves free, so that the next one isn't due at once, and the most of all there is room for.
const GROWTH = 10_000;
const MOST_GROWTH = 1 / 6;
// How many of the last exchanges stay as they were, and how many if that is still too long.
const KEPT = 6;
const KEPT_AT_LEAST = 3;
// If the model has so little context that not even those fit.
const FEWER = [2, 1];
// Of each of the Learner's older messages, in characters.
const MAX_LENGTH = 600;

/**
 * What to save with the Learner's message when it is sent. Starts the model again first if it has to,
 * also to leave room for what was looked up when the message came to nothing before.
 */
export async function turnWithRoom(ctx: MutationCtx, thread: Doc<"threads">, said: Said, lookupSize = 0) {
  const history = await historyOf(ctx, thread._id);
  const turn = await turnFor(ctx, thread, said, history);
  const readsImages = await tutorReadsImages(ctx, thread);
  const sizeWith = (start: Parameters<typeof asSent>[0]) =>
    sizeOf([...asSent(start), { role: "learner", text: turn.sent, pictures: turn.pictures, photos: said.photos }], readsImages);
  const size = sizeWith(history);
  const most = mostTokens((await modelFor(ctx, thread, "tutoring")).context) - lookupSize;
  const long = Math.min(LONG, most);
  if (size <= long) return turn;

  const shorterWith = await shortener(ctx, thread, history);
  const without = (count: number) => shorterWith(count, { wrote: [], questions: [] });
  const limit = Math.min(most, Math.max(long, sizeWith(without(KEPT_AT_LEAST)) + ROOM));
  if (size <= limit) return turn;

  const fits = (start: Parameters<typeof sizeWith>[0]) => sizeWith(start) <= limit - Math.min(GROWTH, most * MOST_GROWTH);
  let shorter = shorterWith(KEPT);
  if (!fits(shorter)) {
    const count = [KEPT_AT_LEAST, ...FEWER].find((count) => fits(without(count))) ?? 1;
    const { wrote, questions } = shorterWith(count).restart;
    // The Learner's oldest messages go first, and the questions only once all of those have.
    const withFewer = (gone: number) =>
      shorterWith(count, {
        wrote: wrote.slice(gone),
        questions: questions.slice(Math.max(0, gone - wrote.length)),
      });
    shorter = withFewer(fewest(wrote.length + questions.length, (gone) => fits(withFewer(gone))));
  }
  // The last exchanges may be all there is.
  if (sizeWith(shorter) >= size) return turn;
  await ctx.db.insert("restarts", { owner: thread.owner, thread: thread._id, ...shorter.restart });
  return await turnFor(ctx, thread, said, await historyOf(ctx, thread._id));
}

/** The lowest number that is enough, given that all above it are too, or `most` if none is. */
function fewest(most: number, isEnough: (n: number) => boolean) {
  let [low, high] = [0, most];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isEnough(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

type Lists = { wrote: string[]; questions: AskedBefore[] };

/** Makes what the model would start again from with so many exchanges kept, and with all of the lists or these. */
async function shortener(ctx: QueryCtx, thread: Doc<"threads">, history: History) {
  const contents = await contentsOf(ctx, thread.project);
  const had = await pagesHad(ctx, thread, history);
  const results = await resultsOf(ctx, history.messages);
  // What went before the last restart was kept as it stood then.
  const withdrawn = await questionsWithdrawn(ctx, thread.project);
  const before = (history.restart?.questions ?? []).map(({ question, questionId, went }) => ({
    question,
    questionId,
    went: questionId !== undefined && withdrawn.has(questionId) ? undefined : went,
  }));
  const starts = history.messages.filter(({ role }) => role === "learner").map(({ n }) => n);

  return (count: number, lists?: Lists) => {
    const from = starts.at(-count) ?? starts[0] ?? 0;
    const older = history.messages.filter(({ n }) => n < from);
    const messages = history.messages.filter(({ n }) => n >= from);
    const { wrote, questions } = lists ?? {
      wrote: [...(history.restart?.wrote ?? []), ...older.flatMap(wordsOf)],
      questions: askedBefore(before, older, results),
    };
    // What the messages that stay have with them isn't given twice.
    const pages = had && !messages.some(had.isWith) ? had : undefined;
    // Those asked in this Thread are in the list already.
    const asked = had?.record.asked.filter(({ question }) => !questions.some((one) => one.question === question));
    // Those that held until now. If they have changed since, the message to answer says so.
    const instructions = messages.some((message) => message.instructions) ? undefined : instructionsHad(history);
    const text = restartText({
      contents: messages.some(({ hasContents }) => hasContents) ? undefined : contents,
      instructions,
      pages: pages && {
        concept: inWords(pages.concept),
        pages: pages.taught,
        record: { ...pages.record, asked: asked ?? [] },
      },
      wrote,
      questions,
    });
    return {
      restart: { from, text, wrote, questions, pagesOf: pages?.concept._id, given: pages?.given, pictures: onceEach(pages?.pictures ?? []), instructions },
      messages,
    };
  };
}

/** What the Learner wrote, on one line. */
function wordsOf({ role, shown }: Doc<"messages">) {
  // The app's own message that began a Review has no words.
  if (role !== "learner" || shown === "") return [];
  // Half of a sign, such as an emoji, can't be saved.
  const cut = shown.slice(0, MAX_LENGTH).replace(/[\uD800-\uDBFF]$/, "");
  return [(shown.length > MAX_LENGTH ? `${cut} [cut]` : shown).replaceAll(/\s*\n\s*/g, " ")];
}

type Result = Extract<Doc<"log">["entry"], { type: "result" }>;

/** The results that these messages gave, oldest first. */
async function resultsOf(ctx: QueryCtx, messages: Doc<"messages">[]) {
  const all = await Promise.all(messages.map(({ _id }) => resultOf(ctx, _id)));
  return all.flatMap((one) => (one && !one.withdrawn ? [one] : []));
}

/** Each question once, those from before the last restart first, with how it went if that is known by now. */
function askedBefore(before: AskedBefore[], replies: Doc<"messages">[], results: Result[]): AskedBefore[] {
  const asked = new Map(before.map((one) => [one.question, one]));
  for (const { role, sent } of replies) {
    const question = role === "tutor" ? askedIn(sent)?.question : undefined;
    if (question !== undefined && !asked.has(question)) asked.set(question, { question });
  }
  for (const { root, question, questionId, kind, outcome } of results) {
    for (const one of [root, question]) {
      if (one !== undefined && asked.has(one)) asked.set(one, { question: one, questionId, went: { kind, outcome } });
    }
  }
  return [...asked.values()];
}
