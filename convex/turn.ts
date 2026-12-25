/**
 * What a turn reads from the database and leaves in it. The decisions are in
 * policy.ts, the words in tutorPrompt.ts, and writing the reply in reply.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { lettersOf } from "./bookContents";
import { isTaught, newContents, tagsOf, taughtConcepts } from "./bookList";
import type { GivenPage } from "./citations";
import { sure } from "./checks";
import { aheadIn, aheadOf, masteredIn } from "./comesNext";
import type { Ahead } from "./comesNext";
import { historyOf } from "./history";
import type { History } from "./history";
import { askedOn, logOn, logResult, partsCorrected, standingOn } from "./learnerModel";
import { bestText } from "./pageReading";
import { pageOf } from "./pages";
import { after, JUST_TELL_ME, mayMoveOn } from "./policy";
import type { Asked, OpenQuestion, State } from "./policy";
import { judgementIn } from "./replyFormat";
import type { Judgement } from "./replyFormat";
import { freeTurnText, holdsConceptPages, judgeText, movedText, noConceptText, SAME_CONCEPT, turnText } from "./tutorPrompt";
import type { AheadInNames, LearnerRecord, NextUp, TaughtPage } from "./tutorPrompt";

// A Concept has a few. More would leave no room for the Thread.
const MAX_PAGES = 40;
// Whatever the model makes of it.
const WANTS_ANSWER = new RegExp(`^${JUST_TELL_ME}[.!]*$`, "i");

/** What to save with the Learner's message when it is sent. */
export async function turnFor(ctx: QueryCtx, thread: Doc<"threads">, message: string, history: History) {
  const { lead } = thread;
  const contents = await newContents(ctx, thread, history);
  const hasContents = contents !== undefined;
  const concept = await conceptOf(ctx, thread);
  if (!concept) {
    const ahead = await aheadIn(ctx, thread);
    const mastered = namesOf(await masteredIn(ctx, thread.project));
    const sent = freeTurnText({ lead, contents, ahead: inNames(ahead), mastered }, message);
    return { lead, sent, hasContents, pagesOf: undefined, given: undefined, next: undefined };
  }

  const isNew = !hasPages(history, concept._id);
  const opening = isNew || thread.opening === true;
  const ahead = await aheadOf(ctx, concept);
  const state = await stateOf(ctx, thread, concept, { lead, opening, next: ahead.next });
  const pages = isNew ? await conceptPages(ctx, concept) : undefined;
  const nextUp = ahead.next && mayMoveOn(state) ? await nextUpFor(ctx, ahead.next, history) : undefined;
  const text = turnText(
    {
      contents,
      concept: inWords(concept),
      state,
      ahead: inNames(ahead),
      pages: pages?.taught,
      record: opening ? await recordOn(ctx, concept) : undefined,
      nextUp,
    },
    message,
  );
  const given = [...(pages?.given ?? []), ...(nextUp?.given ?? [])];
  return {
    lead,
    sent: text,
    hasContents,
    pagesOf: isNew ? concept._id : undefined,
    given: pages || nextUp ? given : undefined,
    next: ahead.next && nextUp && { concept: ahead.next._id, withPages: nextUp.pages !== undefined },
  };
}

/** The Concept that the reply may go on to, as the tutor gets it. */
async function nextUpFor(
  ctx: QueryCtx,
  concept: Doc<"concepts">,
  history: History,
): Promise<NextUp & { given: ReturnType<typeof asGiven>[] }> {
  const pages = hasPages(history, concept._id) ? undefined : await conceptPages(ctx, concept);
  return {
    concept: inWords(concept),
    standing: standingOn(concept, await logOn(ctx, concept)),
    pages: pages?.taught,
    record: await recordOn(ctx, concept),
    given: pages?.given ?? [],
  };
}

/** What a Thread knows of the others: what is mastered, and the questions asked on this Concept. */
async function recordOn(ctx: QueryCtx, concept: Doc<"concepts">): Promise<LearnerRecord> {
  const others = (await masteredIn(ctx, concept.project)).filter(({ _id }) => _id !== concept._id);
  return { mastered: namesOf(others), asked: await askedOn(ctx, concept) };
}

function inNames({ next, chapter, missing }: Ahead): AheadInNames {
  return { next: next?.name, chapter, missing: namesOf(missing) };
}

function namesOf(concepts: Doc<"concepts">[]) {
  return concepts.map(({ name }) => name);
}

/** Has the Thread go by what the Learner corrected or chose since the last reply was begun, now that they send a message. */
export async function beginTurn(ctx: MutationCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  return await beginChosen(ctx, await afterCorrections(ctx, thread));
}

/**
 * Forgets what a correction since the last reply overrode: that Parts were explained,
 * and that the open question gave its result. An answer to it still counts, but the
 * help that was given with it was given.
 */
async function afterCorrections(ctx: MutationCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  const { openQuestion, explained = [] } = thread;
  if (!openQuestion?.missed && explained.length === 0) return thread;
  const last = await lastReply(ctx, thread._id);
  const corrected = await partsCorrected(ctx, thread.project, last?._creationTime ?? 0);
  if (corrected.size === 0) return thread;
  const left = {
    openQuestion: openQuestion && corrected.has(openQuestion.part) ? { ...openQuestion, missed: false } : openQuestion,
    explained: explained.filter((id) => !corrected.has(id)),
  };
  await ctx.db.patch(thread._id, left);
  return { ...thread, ...left };
}

/** The tutor's last reply in a Thread, or its last one before this place. */
function lastReply(ctx: QueryCtx, thread: Id<"threads">, before = Infinity) {
  return ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread).lt("n", before))
    .order("desc")
    .filter((q) => q.eq(q.field("role"), "tutor"))
    .first();
}

/** Makes the Concept that the Learner chose the one being taught. */
async function beginChosen(ctx: MutationCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  const { chosen, concept } = thread;
  if (!chosen) return thread;
  // The reply to their last message may have gone there by itself.
  const begun = chosen === concept ? {} : { ...NOT_KEPT, concept: chosen, opening: true as const };
  await ctx.db.patch(thread._id, { ...begun, chosen: undefined });
  return { ...thread, ...begun, chosen: undefined };
}

/**
 * What the tutor gets when it asks for the Concept of this name, in place of
 * replying to a message. The Thread moves there once the reply has ended.
 */
export async function moveTo(ctx: QueryCtx, thread: Doc<"threads">, message: Doc<"messages">, name: string) {
  const concepts = await taughtConcepts(ctx, thread.project);
  const concept = concepts.find((one) => plain(one.name) === plain(name));
  if (!concept) return { answer: noConceptText(name, concepts.map((one) => one.name)), given: [] };
  if (concept._id === thread.concept) return { answer: SAME_CONCEPT, given: [] };

  const lead = message.lead ?? thread.lead;
  const ahead = await aheadOf(ctx, concept);
  const state = await stateOf(ctx, { ...thread, ...NOT_KEPT }, concept, { lead, opening: true });
  const pages = hasPages(await historyOf(ctx, thread._id), concept._id) ? undefined : await conceptPages(ctx, concept);
  return {
    answer: movedText({
      concept: inWords(concept),
      state,
      ahead: inNames(ahead),
      pages: pages?.taught,
      record: await recordOn(ctx, concept),
    }),
    given: pages?.given ?? [],
    pagesOf: concept._id,
  };
}

/** What a Thread doesn't keep when it goes on to another Concept. */
const NOT_KEPT = { openQuestion: undefined, askedBack: undefined, taught: undefined, opening: undefined, stays: undefined };

/** A Concept's name as a model may write it from memory. */
function plain(name: string) {
  return lettersOf(name.normalize("NFKD").replaceAll(/\\[a-zA-Z]+/g, ""));
}

/** What to ask about a message whose reply doesn't say how it was judged, or null if it doesn't matter. */
export async function judgeRequestFor(ctx: QueryCtx, message: Doc<"messages">, reply: Doc<"messages">) {
  const thread = await threadFor(ctx, reply);
  const concept = await conceptOf(ctx, thread);
  if (!concept || WANTS_ANSWER.test(message.shown)) return null;
  const state = await stateOf(ctx, thread, concept, stateThen(thread, message, reply));
  const before = await lastReply(ctx, thread._id, message.n);
  return judgeText({ concept: inWords(concept), state }, { before: before?.shown, message: message.shown });
}

/** How the message was judged, if the reply has got that far or the message leaves no doubt. */
export function judgementOf(message: Doc<"messages">, reply: string): Judgement | undefined {
  const judgement = judgementIn(reply);
  if (!WANTS_ANSWER.test(message.shown)) return judgement;
  return { kind: "wants_answer", misjudged: judgement?.misjudged ?? false };
}

/** Brings the Thread and the log up to date with a message and the reply to it, once that has ended. */
export async function recordTurn(
  ctx: MutationCtx,
  message: Doc<"messages">,
  { reply, judged, ...turn }: {
    reply: Doc<"messages">;
    judged?: Judgement & { model: string };
    asked?: Asked;
    stopped?: boolean;
  },
) {
  const thread = await threadFor(ctx, reply);
  const concept = await conceptOf(ctx, thread);
  if (!concept) return;
  const next = message.next && !reply.pagesOf ? await ctx.db.get(message.next.concept) : null;
  const then = { ...stateThen(thread, message, reply), next: next ?? undefined };
  const state = await stateOf(ctx, thread, concept, then);
  const { open, askedBack, taught, explained, result, movesOn } = after(state, {
    ...turn,
    kind: judged?.kind,
    answer: message.shown,
  });
  const on = movesOn ? sure(next)._id : concept._id;
  await ctx.db.patch(thread._id, {
    concept: on,
    opening: undefined,
    stays: !movesOn && state.status === "mastered" && (state.opening || state.stays) ? true : undefined,
    openQuestion: open,
    askedBack,
    taught,
    ...(explained && { explained: [...new Set([...(thread.explained ?? []), explained])] }),
  });
  if (turn.asked && !turn.stopped) {
    await ctx.db.patch(reply._id, { asked: { concept: on, question: turn.asked.question } });
  }
  if (!result) return;
  // The answer came before the reply to it was begun, which a correction may have come after.
  await logResult(ctx, concept, reply._creationTime, { ...result, model: sure(judged).model, message: reply._id });
}

/** The Concept being taught, if the Thread has one that can be asked about. */
async function conceptOf(ctx: QueryCtx, thread: Doc<"threads">) {
  const concept = thread.concept && (await ctx.db.get(thread.concept));
  return concept && isTaught(concept) ? concept : null;
}

/** The Thread as a reply goes on from it, which may have moved to another Concept first. */
export async function threadFor(ctx: QueryCtx, { thread: id, pagesOf }: Doc<"messages">): Promise<Doc<"threads">> {
  const thread = sure(await ctx.db.get(id));
  return pagesOf ? { ...thread, ...NOT_KEPT, concept: pagesOf } : thread;
}

/**
 * What held when a message was sent, which is what the reply went by. The Learner
 * may have changed who leads since, or answered in another Thread on the Concept.
 */
function stateThen({ lead, concept, opening }: Doc<"threads">, message: Doc<"messages">, reply: Doc<"messages">) {
  return {
    // The empty reply was made in the same moment.
    until: reply._creationTime,
    lead: message.lead ?? lead,
    opening: opening === true || (concept !== undefined && [message.pagesOf, reply.pagesOf].includes(concept)),
  };
}

async function stateOf(
  ctx: QueryCtx,
  { openQuestion, askedBack = false, taught, explained = [], stays }: Doc<"threads">,
  concept: Doc<"concepts">,
  { until = Infinity, next, ...then }: Pick<State, "lead" | "opening"> & { until?: number; next?: Doc<"concepts"> },
): Promise<State> {
  const standingThen = async (one: Doc<"concepts">) =>
    standingOn(one, (await logOn(ctx, one)).filter(({ _creationTime }) => _creationTime < until));
  const standing = await standingThen(concept);
  const parts = standing.parts.map((part) =>
    part.state !== "passed" && explained.includes(part.id) ? { ...part, state: "shown" as const } : part,
  );
  const open: OpenQuestion | undefined =
    openQuestion && parts.some(({ id }) => id === openQuestion.part) ? openQuestion : undefined;
  return { ...then, ...standing, parts, open, askedBack, taught, stays: stays && standing.status === "mastered", next: next && (await standingThen(next)) };
}

function inWords({ name, can, parts }: Doc<"concepts">) {
  return { name, can, parts: parts.map(({ text }) => text) };
}

/** Whether the model has been given the Concept's pages in this Thread. */
function hasPages({ restart, messages }: History, concept: Id<"concepts">) {
  return restart?.pagesOf === concept || messages.some((message) => isWithPages(message, concept));
}

/** Whether the Concept's pages went to the model with a message, or with what was looked up for it. */
function isWithPages({ role, pagesOf, next, lookups = [] }: Doc<"messages">, concept: Id<"concepts">) {
  if (next?.withPages && next.concept === concept) return true;
  if (pagesOf !== concept) return false;
  // A Thread that comes back to a Concept doesn't get them again.
  return role === "learner" || lookups.some(({ by, answer }) => by === "concept" && holdsConceptPages(answer));
}

/** The pages of the Concept being taught, if the model has been given them in this Thread. */
export async function pagesHad(ctx: QueryCtx, thread: Doc<"threads">, history: History) {
  const concept = await conceptOf(ctx, thread);
  if (!concept || !hasPages(history, concept._id)) return undefined;
  const isWith = (message: Doc<"messages">) => isWithPages(message, concept._id);
  const record = await recordOn(ctx, concept);
  return { concept, isWith, record, ...(await conceptPages(ctx, concept)) };
}

/** A Concept's pages as the tutor gets them, and which those are. */
async function conceptPages(ctx: QueryCtx, concept: Doc<"concepts">) {
  const pages = await pagesOf(ctx, concept);
  return { taught: await asTaught(ctx, concept.project, pages), given: pages.map(asGiven) };
}

/** The pages that a Concept is taught from. */
async function pagesOf(ctx: QueryCtx, { quotes, taughtFrom }: Doc<"concepts">) {
  const numbers = quotes.filter(({ source }) => source === taughtFrom).flatMap(({ pages }) => pages);
  const inOrder = [...new Set(numbers)].toSorted((a, b) => a - b).slice(0, MAX_PAGES);
  const pages = await Promise.all(inOrder.map((n) => pageOf(ctx, taughtFrom, n)));
  return pages.flatMap((page) => (page ? [page] : []));
}

/** The pages that went to the model in a Thread with these, to check Citations against. */
export async function pagesGiven(
  ctx: QueryCtx,
  thread: Id<"threads">,
  sentWith: Pick<Doc<"messages">, "given" | "pagesOf">[],
): Promise<GivenPage[]> {
  const { project } = sure(await ctx.db.get(thread));
  const tagOf = await tagsOf(ctx, project);
  const given = await Promise.all(
    sentWith.map(async ({ given, pagesOf: concept }) => {
      if (given || !concept) return given ?? [];
      // It was sent before the app kept a list.
      const taught = await ctx.db.get(concept);
      return taught ? (await pagesOf(ctx, taught)).map(asGiven) : [];
    }),
  );
  const once = new Map(given.flat().map((one) => [`${one.source} ${one.page}`, one]));
  const pages = await Promise.all([...once.values()].map(({ source, page }) => pageOf(ctx, source, page)));
  return pages.flatMap((page) => {
    if (!page) return [];
    const { source, n, printed, text, vision } = page;
    return [{ source, tag: tagOf(source), n, printed, texts: vision ? [vision.text, text] : [text] }];
  });
}

/** Pages as the tutor gets them, with the best text there is now. */
export async function asTaught(ctx: QueryCtx, project: Id<"projects">, pages: Doc<"pages">[]): Promise<TaughtPage[]> {
  const tagOf = await tagsOf(ctx, project);
  return pages.map((page) => ({ tag: tagOf(page.source), printed: page.printed, text: bestText(page).text }));
}

export function asGiven({ source, n }: Doc<"pages">) {
  return { source, page: n };
}
