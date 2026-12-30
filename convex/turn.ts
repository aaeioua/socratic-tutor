/**
 * What a turn reads from the database and leaves in it. The decisions are in
 * policy.ts, the words in tutorPrompt.ts, and writing the reply in reply.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { lettersOf } from "./bookContents";
import { booksOf, isBookless, isTaught, newContents, tagsOf, taughtConcepts } from "./bookList";
import type { GivenPage } from "./citations";
import { sure } from "./checks";
import { aheadIn, aheadOf, masteredIn } from "./comesNext";
import type { Ahead } from "./comesNext";
import { conceptOnMap } from "./concepts";
import { valuesAt } from "./fitting";
import { onceEach, picturesOf } from "./figures";
import type { PagePicture } from "./figures";
import { historyOf, messageFor } from "./history";
import type { History } from "./history";
import { newInstructions } from "./instructions";
import { asOf, askedOn, misjudgedIn, logEnding, logOn, logResult, ownerOf, partsCorrected, resultOf, standingOn, takeBack, withdraw } from "./learnerModel";
import type { Entry } from "./learnerModel";
import { mergesIn } from "./merges";
import type { Which } from "./model";
import { bestText } from "./pageReading";
import { pageOf } from "./pages";
import { placeNamer } from "./placeNames";
import { after, askedAgain, DEFAULT_STEPS, isLast, JUST_TELL_ME, mayMoveOn } from "./policy";
import type { Asked, OpenQuestion, Result, State, Steps } from "./policy";
import { askedIn, judgementIn } from "./replyFormat";
import type { Judgement } from "./replyFormat";
import { leftInReview, nextInReview, reviewedPart } from "./reviewPlace";
import { sourcesUsed } from "./taughtFrom";
import { stepsFor } from "./teachingSettings";
import { freeTurnText, holdsConceptPages, judgeText, movedText, noConceptText, SAME_CONCEPT, STAYS_IN_REVIEW, turnText } from "./tutorPrompt";
import type { AheadInNames, Disputed, LearnerRecord, NextUp, TaughtPage } from "./tutorPrompt";

// A Concept has a few. More would leave no room for the Thread.
const MAX_PAGES = 40;
const WANTS_ANSWER = new RegExp(`^${JUST_TELL_ME}[.!]*$`, "i");

/**
 * What the Learner says, with its photos, and the reply that they dispute with it if they pressed the button for that.
 * Or it has no text, and is the app's own message that begins a Review or has it go on.
 */
export type Said = { text: string; photos?: Id<"_storage">[]; disputes?: Id<"messages">; beginsReview?: true };

/** What to save with the Learner's message when it is sent. */
export async function turnFor(ctx: QueryCtx, thread: Doc<"threads">, { text: message, disputes, beginsReview }: Said, history: History) {
  const { lead, answeredOffers } = thread;
  const steps = await stepsFor(ctx, thread);
  const contents = await newContents(ctx, thread, history);
  const hasContents = contents !== undefined;
  const instructions = await newInstructions(ctx, thread, history);
  const disputed = disputes && (await disputedBy(ctx, disputes));
  const concept = await conceptOf(ctx, thread);
  if (!concept) {
    // A Review keeps to its own Concepts, also once the last of them was deleted.
    const ahead = thread.review ? { missing: [] } : await aheadIn(ctx, thread);
    const mastered = namesOf(await masteredIn(ctx, thread.project));
    const sent = freeTurnText({ lead, contents, instructions, ahead: await inNames(ctx, thread, ahead), mastered, answeredOffers, disputed }, message);
    return { lead, steps, sent, hasContents, instructions: instructions?.now, pagesOf: undefined, pagesAgain: undefined, given: undefined, pictures: undefined, next: undefined };
  }

  const had = await pagesHadOf(ctx, history, concept);
  const isNew = had !== "all";
  const opening = had === "none" || thread.opening === true;
  const ahead = thread.review ? { next: await nextInReview(ctx, thread), missing: [] } : await aheadOf(ctx, thread, concept);
  const state = await stateOf(ctx, thread, concept, { lead, ...steps, opening, next: ahead.next });
  const pages = isNew ? await conceptPages(ctx, concept) : undefined;
  const nextUp = ahead.next && mayMoveOn(state) ? await nextUpFor(ctx, thread, ahead.next, history) : undefined;
  const text = turnText(
    {
      contents,
      instructions,
      concept: inWords(concept),
      state,
      ahead: await inNames(ctx, thread, ahead),
      pages: pages?.taught,
      record: opening || isNew || (thread.review && (await isAskedSince(ctx, thread, concept))) ? await recordOn(ctx, thread, concept) : undefined,
      nextUp,
      answeredOffers,
      disputed,
    },
    beginsReview ? undefined : message,
  );
  const given = [...(pages?.given ?? []), ...(nextUp?.given ?? [])];
  return {
    lead,
    steps,
    sent: text,
    hasContents,
    instructions: instructions?.now,
    pagesOf: isNew ? concept._id : undefined,
    pagesAgain: had === "some" ? (true as const) : undefined,
    given: pages || nextUp ? given : undefined,
    pictures: onceEach([...(pages?.pictures ?? []), ...(nextUp?.pictures ?? [])]),
    next: ahead.next && nextUp && { concept: ahead.next._id, withPages: nextUp.pages !== undefined },
  };
}

/** What the tutor is told of a reply that is disputed. It may no longer have that itself. */
async function disputedBy(ctx: QueryCtx, id: Id<"messages">): Promise<Disputed> {
  const reply = sure(await ctx.db.get(id));
  const result = await resultOf(ctx, id);
  const answer = [(await messageFor(ctx, reply)).shown];
  let asked = await lastReply(ctx, reply.thread, reply.n);
  // The message only said what a gap is, in the answer before it.
  while (asked?.judged?.kind === "unreadable") {
    answer.unshift((await messageFor(ctx, asked)).shown);
    asked = await lastReply(ctx, reply.thread, asked.n);
  }
  return {
    question: result?.question ?? askedIn(asked?.sent ?? "")?.question,
    answer: answer.join("\n\n"),
    kind: reply.judged?.kind,
    reply: reply.shown,
  };
}

/** The Concept that the reply may go on to, as the tutor gets it. */
async function nextUpFor(
  ctx: QueryCtx,
  thread: Doc<"threads">,
  concept: Doc<"concepts">,
  history: History,
): Promise<NextUp & { given: ReturnType<typeof asGiven>[]; pictures: PagePicture[] }> {
  const pages = (await pagesHadOf(ctx, history, concept)) === "all" ? undefined : await conceptPages(ctx, concept);
  return {
    concept: inWords(concept),
    standing: standingOn(concept, await logOn(ctx, concept)),
    pages: pages?.taught,
    record: await recordOn(ctx, thread, concept),
    given: pages?.given ?? [],
    pictures: pages?.pictures ?? [],
  };
}

/** Whether the Learner was asked about a Concept in another Thread since the last reply in this one. */
async function isAskedSince(ctx: QueryCtx, { _id: thread, project }: Doc<"threads">, { _id: concept }: Doc<"concepts">) {
  const last = await lastReply(ctx, thread);
  const { familyOf, isOn } = await mergesIn(ctx, project);
  for (const id of familyOf(concept)) {
    const replies = ctx.db
      .query("messages")
      .withIndex("by_asked", (q) => q.eq("asked.concept", id).gt("_creationTime", last?._creationTime ?? 0))
      .filter((q) => q.neq(q.field("thread"), thread));
    for await (const { asked } of replies) if (asked && isOn(concept, asked)) return true;
  }
  return false;
}

/** What a Thread knows of the others: what is mastered, and the questions asked on this Concept. */
async function recordOn(ctx: QueryCtx, thread: Doc<"threads">, concept: Doc<"concepts">): Promise<LearnerRecord> {
  const others = (await masteredIn(ctx, concept.project)).filter(({ _id }) => _id !== concept._id);
  const asked = await askedOn(ctx, concept);
  const place = reviewedPart(thread, concept);
  const part = place === undefined ? undefined : concept.parts[place]?.id;
  if (place === undefined || !part) return { mastered: namesOf(others), asked };
  return {
    mastered: namesOf(others),
    asked: asked.filter((one) => one.part !== part),
    reviewed: { part: place, asked: asked.filter((one) => one.part === part) },
  };
}

async function inNames(ctx: QueryCtx, { project }: Doc<"threads">, { next, chapter, missing }: Ahead): Promise<AheadInNames> {
  return { next: next?.name, chapter, missing: namesOf(missing), isBookless: await isBookless(ctx, project) };
}

function namesOf(concepts: Doc<"concepts">[]) {
  return concepts.map(({ name }) => name);
}

/** Has the Thread go by what the Learner corrected, deleted or chose since the last reply was begun, now that they send a message. */
export async function beginTurn(ctx: MutationCtx, sentIn: Doc<"threads">, { disputes }: Said): Promise<Doc<"threads">> {
  const before = await threadApart(ctx, sentIn);
  await saveNow(ctx, { ...before, before: teachingIn(before) });
  const left = await withoutDeleted(ctx, before);
  const thread = await withoutReviewed(ctx, await afterCorrections(ctx, left), disputes !== undefined);
  // A dispute is about what came before, so what they chose waits for the message after it.
  return disputes ? thread : await beginChosen(ctx, thread);
}

/** Saves a Thread with its Concepts and Parts as they are now that some were merged, which is how it was read. */
async function saveNow(ctx: MutationCtx, thread: Doc<"threads">) {
  await ctx.db.patch(thread._id, { ...teachingIn(thread), before: thread.before, review: thread.review });
}

/** Saves a Thread as it is once a merge was undone, or a Concept split. */
export async function saveApart(ctx: MutationCtx, thread: Doc<"threads">) {
  await saveNow(ctx, await threadApart(ctx, thread));
}

/**
 * Where a Thread stands if a merge has been undone since it was saved, or a Concept split: its open question
 * goes to the Concept that has its Part, and so do those of a Review, which has back what a merge had left out.
 */
async function threadApart(ctx: QueryCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  const { review } = thread;
  const merges = await mergesIn(ctx, thread.project);
  const ownerNow = async (id: Id<"concepts">, part: string) => {
    const { _id: owner } = await ownerOf(ctx, sure(await ctx.db.get(id)), part);
    const holder = merges.holderNow(owner, part);
    if (holder === merges.conceptNow(id)) return id;
    // If that is merged, it comes back with an undo.
    return merges.conceptNow(owner) === holder ? owner : holder;
  };
  const items = await Promise.all((review?.items ?? []).map(async ({ concept, part }) => ({ concept: await ownerNow(concept, part), part })));
  const conceptAt = async ({ concept, openQuestion, reviewDone }: NonNullable<Doc<"threads">["before"]>) => {
    if (!concept) return undefined;
    // The place that a Review has got to goes by its Concept.
    // Once it is done, that no longer matters.
    const item = review && !reviewDone ? items[review.items.findLastIndex((one) => one.concept === concept)] : undefined;
    return item?.concept ?? (openQuestion ? await ownerNow(concept, openQuestion.part) : concept);
  };
  const concept = await conceptAt(thread);
  const before = thread.before && { ...thread.before, concept: await conceptAt(thread.before) };
  if (!review) return { ...thread, concept, before };

  const asked = new Set(items.map((one) => merges.conceptNow(one.concept)));
  const repeats = [];
  for (const { concept, part } of review.repeats ?? []) {
    const one = { concept: await ownerNow(concept, part), part };
    const now = merges.conceptNow(one.concept);
    if (thread.reviewDone || asked.has(now)) repeats.push(one);
    else {
      items.push(one);
      asked.add(now);
    }
  }
  return { ...thread, concept, before, review: { ...review, items, repeats: repeats.length > 0 ? repeats : undefined } };
}

/** Where a Thread stands in what it teaches, with what isn't there as undefined, so that a patch clears it. */
function teachingIn({
  concept, chosen, opening, stays, openQuestion, askedBack, taught, explained, admitted, reviewDone,
}: NonNullable<Doc<"threads">["before"]>) {
  return { concept, chosen, opening, stays, openQuestion, askedBack, taught, explained, admitted, reviewDone };
}

/**
 * Takes back the last reply in a Thread with all that came of it, because the message
 * it answers is being edited. A result that the tutor admitted to be wrong stays withdrawn.
 */
export async function goBack(ctx: MutationCtx, thread: Doc<"threads">, reply: Doc<"messages">): Promise<Doc<"threads">> {
  const before = teachingIn(sure(thread.before));
  // A result shows in the Thread, also if the reply was stopped before its first word.
  const isSeen = reply.shown.trim() !== "" || (await resultOf(ctx, reply._id)) !== undefined;
  if (before.openQuestion && isSeen) before.openQuestion = askedAgain(before.openQuestion, reply.judged?.kind);
  await takeBack(ctx, reply._id);
  await ctx.db.delete(reply._id);
  await ctx.db.patch(thread._id, before);
  return { ...thread, ...before };
}

/** Has a Thread leave a Concept that the Learner deleted, with the question that was open on it. A Review still needs it to know its place. */
async function withoutDeleted(ctx: MutationCtx, thread: Doc<"threads">): Promise<Doc<"threads">> {
  const isDeleted = async (id?: Id<"concepts">) => id !== undefined && (await conceptOnMap(ctx, id)) === null;
  const left = {
    ...((await isDeleted(thread.chosen)) && { chosen: undefined }),
    ...((await isDeleted(thread.concept)) && { ...NOT_KEPT, concept: thread.review && thread.concept }),
  };
  await ctx.db.patch(thread._id, left);
  return { ...thread, ...left };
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

/**
 * Has a Review with no question open go past what the Learner has shown in another Thread since. With
 * one open, or in a dispute, it stays where it is, unless they removed the Part that it asks about or deleted its Concept.
 */
async function withoutReviewed(ctx: MutationCtx, thread: Doc<"threads">, inDispute: boolean): Promise<Doc<"threads">> {
  if (!thread.review || thread.reviewDone) return thread;
  const concept = await conceptOnMap(ctx, thread.concept);
  const isRemoved = !concept || reviewedPart(thread, concept) === -1;
  if ((thread.openQuestion || inDispute) && !isRemoved) return thread;
  const [left] = await leftInReview(ctx, thread);
  if (left?.concept === thread.concept) return thread;
  const on = left ? { ...NOT_KEPT, concept: left.concept } : { openQuestion: undefined, reviewDone: true as const };
  await ctx.db.patch(thread._id, on);
  return { ...thread, ...on };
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
export async function moveTo(ctx: QueryCtx, thread: Doc<"threads">, message: Doc<"messages">, reply: Doc<"messages">, name: string) {
  if (thread.review) return { answer: STAYS_IN_REVIEW, given: [] };
  const concepts = await taughtConcepts(ctx, thread.project);
  const found = concepts.find((one) => plainName(one.name) === plainName(name));
  if (!found) return { answer: noConceptText(name, concepts.map((one) => one.name), await isBookless(ctx, thread.project)), given: [] };
  if (found._id === thread.concept) return { answer: SAME_CONCEPT, given: [] };
  // The Parts are given as they were when the reply was begun, because its question is recorded by those.
  const until = reply._creationTime;
  const { parts } = await conceptAsOf(ctx, found, until);
  const concept = { ...found, parts };

  const { lead, ...steps } = settingsThen(thread, message);
  const ahead = await aheadOf(ctx, thread, concept);
  const state = await stateOf(ctx, { ...thread, ...NOT_KEPT }, found, { until, lead, ...steps, opening: true });
  const had = await pagesHadOf(ctx, await historyOf(ctx, thread._id), concept);
  const pages = had === "all" ? undefined : await conceptPages(ctx, concept);
  return {
    answer: movedText({
      concept: inWords(concept),
      state,
      ahead: await inNames(ctx, thread, ahead),
      pages: pages?.taught,
      record: await recordOn(ctx, thread, concept),
    }),
    given: pages?.given ?? [],
    pictures: onceEach(pages?.pictures ?? []),
    pagesOf: concept._id,
  };
}

/** What a Thread doesn't keep when it goes on to another Concept. */
export const NOT_KEPT = { openQuestion: undefined, askedBack: undefined, taught: undefined, opening: undefined, stays: undefined };

/** A Concept's name as a model may write it from memory. */
export function plainName(name: string) {
  return lettersOf(name.normalize("NFKD").replaceAll(/\\[a-zA-Z]+/g, ""));
}

/** What to ask about a message whose reply doesn't say how it was judged, or null if it doesn't matter. */
export async function judgeRequestFor(ctx: QueryCtx, message: Doc<"messages">, reply: Doc<"messages">) {
  const thread = await threadFor(ctx, reply);
  const concept = await conceptOf(ctx, thread);
  if (!concept || kindOf(message)) return null;
  const state = await stateOf(ctx, thread, concept, stateThen(thread, message, reply));
  const before = await lastReply(ctx, thread._id, message.n);
  const then = await conceptAsOf(ctx, concept, reply._creationTime);
  return judgeText({ concept: inWords(then), state }, { before: before?.shown, message: message.shown });
}

/** What a message is, whatever the model makes of it, if a button says so. */
function kindOf({ shown, disputes, beginsReview }: Doc<"messages">) {
  if (beginsReview) return "other";
  if (disputes) return "pushback";
  return WANTS_ANSWER.test(shown) ? "wants_answer" : undefined;
}

/** How the message was judged, if the reply has got that far or the message leaves no doubt. */
export function judgementOf(message: Doc<"messages">, reply: string): Judgement | undefined {
  const judgement = judgementIn(reply);
  const kind = kindOf(message);
  return kind ? { misjudged: false, ...judgement, kind } : judgement;
}

/** Brings the Thread and the log up to date with a message and the reply to it, once that has ended. */
export async function recordTurn(
  ctx: MutationCtx,
  message: Doc<"messages">,
  { reply, judged, ...turn }: {
    reply: Doc<"messages">;
    judged?: Judgement & Which;
    asked?: Asked;
    stopped?: boolean;
  },
) {
  const withdrawn = judged?.misjudged ? await withdrawMisjudged(ctx, message, judged) : undefined;
  const thread = await threadFor(ctx, reply);
  const concept = await conceptOf(ctx, thread);
  if (!concept) {
    // It was deleted while the reply was written, which may have moved there. Nothing stays open, also if it is brought back.
    // With its Source removed, it is gone for good.
    const isLeft = thread.concept && (await ctx.db.get(thread.concept));
    await ctx.db.patch(thread._id, { ...NOT_KEPT, concept: isLeft ? thread.concept : undefined });
    return;
  }
  const next = message.next && !reply.pagesOf ? await ctx.db.get(message.next.concept) : null;
  const then = { ...stateThen(thread, message, reply), next: next ?? undefined };
  const state = await stateOf(ctx, thread, concept, then);
  // If the next Concept went with its Source while the reply went on to it, a question on it is for nothing.
  const isNextGone = message.next !== undefined && !reply.pagesOf && !next;
  const asked = isNextGone && judged && isLast(state, judged.kind) ? undefined : turn.asked;
  // Without its result, the open question can give one again.
  const before = state.open && withdrawn && isAbout(withdrawn, state.open) ? { ...state.open, missed: false } : state.open;
  const { open, askedBack, taught, explained, result, ending, movesOn, reviewDone } = after({ ...state, open: before }, {
    ...turn,
    asked,
    kind: judged?.kind,
    answer: message.shown,
    message: message._id,
    reply: reply._id,
  });
  const on = movesOn ? sure(next)._id : concept._id;
  await ctx.db.patch(thread._id, {
    concept: on,
    opening: undefined,
    stays: !movesOn && state.status === "mastered" && (state.opening || state.stays) ? true : undefined,
    openQuestion: open,
    askedBack,
    taught,
    admitted: undefined,
    ...(reviewDone && { reviewDone }),
    ...(explained && { explained: [...new Set([...(thread.explained ?? []), explained])] }),
  });
  if (asked && !turn.stopped) {
    // After a merge, it goes with the Concept that has its Part, as its result will.
    const { _id } = open ? await ownerOf(ctx, movesOn ? sure(next) : concept, open.part) : { _id: on };
    await ctx.db.patch(reply._id, { asked: { concept: _id, part: open?.part, question: asked.question } });
  }
  // The answer came before the reply to it was begun, which a correction may have come after.
  const at = reply._creationTime;
  if (result) await logResult(ctx, concept, at, { ...result, model: sure(judged).model, effort: sure(judged).effort, message: reply._id });
  // After its result, so that the next result on the Part is that of another question.
  if (ending) await logEnding(ctx, concept, at, { ...ending, message: reply._id });
  // A merge may have been undone while the reply was written.
  await saveApart(ctx, sure(await ctx.db.get(thread._id)));
}

/**
 * Withdraws the result that the tutor finds it was wrong to give: that of the reply
 * the Learner disputes by the button, else of the answer that the tutor quotes, else
 * the last one. If that reply only held to an earlier judgement, the quote counts too.
 */
async function withdrawMisjudged(ctx: MutationCtx, { thread: id, disputes }: Doc<"messages">, { misjudgedAnswer }: Judgement) {
  const thread = sure(await ctx.db.get(id));
  // It admits again what it did before the edit, which it doesn't know of any more.
  if (thread.admitted && !misjudgedAnswer && !disputes) return undefined;
  const disputed = disputes && (await ctx.db.get(disputes));
  const result =
    disputed && disputed.judged?.kind !== "pushback"
      ? await resultOf(ctx, disputed._id)
      : await misjudgedIn(ctx, thread, misjudgedAnswer);
  if (!result || result.withdrawn) return undefined;
  await withdraw(ctx, result);
  // It stays withdrawn if this message is edited, so the question can give one again then too.
  const { openQuestion: open, ...before } = thread.before ?? {};
  const openQuestion = open && isAbout(result, open) ? { ...open, missed: false } : open;
  if (thread.before) await ctx.db.patch(id, { before: { ...before, openQuestion, admitted: result._id } });
  return result;
}

function isAbout({ questionId }: Pick<Result, "questionId">, open: OpenQuestion) {
  return questionId === open.id;
}

/**
 * Withdraws the result of an answer whose photo was misread. The Learner has seen the
 * reply, so if the question is still open, no later answer to it counts, also if their
 * last message is edited.
 */
export async function withdrawMisread(ctx: MutationCtx, thread: Doc<"threads">, result: Pick<Result, "questionId"> & Pick<Entry, "_id" | "concept">) {
  await withdraw(ctx, result, "misread");
  const uncounted = (open?: OpenQuestion) => (open && isAbout(result, open) ? { ...open, missed: false, replySeen: "to_answer" as const } : open);
  await saveNow(ctx, {
    ...thread,
    openQuestion: uncounted(thread.openQuestion),
    before: thread.before && { ...thread.before, openQuestion: uncounted(thread.before.openQuestion) },
  });
}

/** The Concept being taught, if the Thread has one that can be asked about. If it was deleted while a reply was written, that counts for nothing. */
async function conceptOf(ctx: QueryCtx, thread: Doc<"threads">) {
  const concept = await conceptOnMap(ctx, thread.concept);
  return concept && isTaught(concept) ? concept : null;
}

/** The Thread as a reply goes on from it, which may have moved to another Concept first. */
export async function threadFor(ctx: QueryCtx, { thread: id, pagesOf }: Doc<"messages">): Promise<Doc<"threads">> {
  const thread = sure(await ctx.db.get(id));
  return pagesOf ? { ...thread, ...NOT_KEPT, concept: pagesOf } : thread;
}

/** Who led when a message was sent, and how the settings for the steps stood. */
function settingsThen({ lead }: Doc<"threads">, message: Doc<"messages">) {
  return { lead: message.lead ?? lead, ...(message.steps ?? DEFAULT_STEPS) };
}

/**
 * What held when a message was sent, which is what the reply went by. The Learner
 * may have changed who leads or how the tutor teaches since, or answered in another Thread on the Concept.
 */
function stateThen(thread: Doc<"threads">, message: Doc<"messages">, reply: Doc<"messages">) {
  const { concept, opening } = thread;
  return {
    // The empty reply was made in the same moment.
    until: reply._creationTime,
    before: message.n,
    ...settingsThen(thread, message),
    opening:
      opening === true ||
      (concept !== undefined && [message.pagesAgain ? undefined : message.pagesOf, reply.pagesOf].includes(concept)),
  };
}

/** A Concept as it was before the Learner's edits from this time on. */
async function conceptAsOf(ctx: QueryCtx, concept: Doc<"concepts">, time: number) {
  return asOf(concept, await logOn(ctx, concept), time).concept;
}

/** Where a Thread stands with a Concept, now or, with `until`, before that time. */
async function stateOf(
  ctx: QueryCtx,
  thread: Doc<"threads">,
  concept: Doc<"concepts">,
  { until = Infinity, before, next, ...then }: Pick<State, "lead" | "opening" | keyof Steps> & {
    until?: number;
    // The place of the message in the Thread, if that isn't the next one.
    before?: number;
    next?: Doc<"concepts">;
  },
): Promise<State> {
  const { openQuestion, askedBack = false, taught, explained = [], stays } = thread;
  const asThen = async (one: Doc<"concepts">) => {
    const then = asOf(one, await logOn(ctx, one), until);
    return { concept: then.concept, standing: standingOn(then.concept, then.log) };
  };
  const { concept: conceptThen, standing } = await asThen(concept);
  const nextThen = next && (await asThen(next));
  const parts = standing.parts.map((part) =>
    part.state !== "passed" && explained.includes(part.id) ? { ...part, state: "shown" as const } : part,
  );
  // Without one on a Part that the Learner has removed.
  const open: OpenQuestion | undefined =
    openQuestion && parts.some(({ id }) => id === openQuestion.part) ? openQuestion : undefined;
  // Which model will judge the answer isn't known when it is sent, so this goes by the one that asked.
  const asker = await lastReply(ctx, thread._id, before);
  return {
    ...then,
    ...standing,
    values: await valuesAt(ctx, thread.owner, until, asker?.model),
    parts,
    open,
    askedBack,
    taught,
    stays: stays && standing.status === "mastered",
    next: nextThen?.standing,
    review: thread.review && {
      part: thread.reviewDone ? undefined : reviewedPart(thread, conceptThen),
      next: nextThen && reviewedPart(thread, nextThen.concept),
    },
  };
}

export function inWords({ name, can, parts, drafted, fromThread }: Doc<"concepts">) {
  return { name, can, parts: parts.map(({ text }) => text), drafted, fromThread };
}

/**
 * Whether the model has been given the Concept's pages in this Thread. It has only some, or too many, if another
 * Concept was merged into it or a Chapter's match undone since, or if they were those of one that is part of it now.
 * Those from before the Learner chose a Source are "some" too.
 */
async function pagesHadOf(ctx: QueryCtx, { restart, messages }: History, concept: Doc<"concepts">): Promise<"all" | "some" | "none"> {
  const { _id, project } = concept;
  const merges = await mergesIn(ctx, project);
  const all = allPagesOf(merges, concept);
  const isWith = (id: Id<"concepts">, { since, until }: Between) =>
    (restart?.pagesOf === id && isBetween(restart, { since, until })) ||
    messages.some((message) => isBetween(message, { since, until }) && isWithPages(message, id));
  if (all.some(({ id, ...times }) => isWith(id, times))) return "all";
  return merges.familyOf(_id).some((id) => isWith(id, { since: 0, until: Infinity })) ? "some" : "none";
}

type Between = { since: number; until: number };
type PagesOf = Between & { id: Id<"concepts"> };

/**
 * The Concepts whose pages are all that this one has, and between which times. One that was split off another
 * has the pages of that, unless its own have changed since. A choice of Source from before the split is that of both,
 * and so is the loss of one that was removed.
 */
function allPagesOf(merges: Awaited<ReturnType<typeof mergesIn>>, { _id, chosenSources, pagesChangedAt = 0 }: Doc<"concepts">): PagesOf[] {
  const from = (id: Id<"concepts">, until: number): PagesOf[] => {
    const since = Math.max(merges.pagesChangedAt(id, until), chosenSources?.at ?? 0, pagesChangedAt);
    const origin = merges.originOf(id);
    return [{ id, since, until }, ...(origin && since < origin.at ? from(origin.from, origin.at) : [])];
  };
  return from(_id, Infinity);
}

function isBetween({ _creationTime, sentAt = _creationTime }: { _creationTime: number; sentAt?: number }, { since, until }: Between) {
  return sentAt > since && sentAt < until;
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
  if (!concept || (await pagesHadOf(ctx, history, concept)) !== "all") return undefined;
  const all = allPagesOf(await mergesIn(ctx, concept.project), concept);
  const isWith = (message: Doc<"messages">) => all.some(({ id, ...times }) => isBetween(message, times) && isWithPages(message, id));
  const record = await recordOn(ctx, thread, concept);
  return { concept, isWith, record, ...(await conceptPages(ctx, concept)) };
}

/** A Concept's pages as the tutor gets them, which those are, and which of them go along as pictures. */
async function conceptPages(ctx: QueryCtx, concept: Doc<"concepts">) {
  const pages = await pagesOf(ctx, concept, await sourcesUsed(ctx, concept));
  const taught = await asTaught(ctx, concept.project, pages);
  return { taught, given: pages.map(asGiven), pictures: await picturesOf(ctx, concept, pages, taught) };
}

/** The pages of a Concept in these Sources, one Source after the other. */
async function pagesOf(ctx: QueryCtx, concept: Doc<"concepts">, sources: Id<"sources">[]) {
  const places = sources.flatMap((from) => {
    const numbers = concept.quotes.filter(({ source }) => source === from).flatMap(({ pages }) => pages);
    return [...new Set(numbers)].toSorted((a, b) => a - b).map((n) => ({ from, n }));
  });
  const pages = await Promise.all(places.slice(0, MAX_PAGES).map(({ from, n }) => pageOf(ctx, from, n)));
  return pages.flatMap((page) => (page ? [page] : []));
}

/** The pages that went to the model in a Thread with these, to check Citations against. */
export async function pagesGiven(
  ctx: QueryCtx,
  thread: Id<"threads">,
  sentWith: Pick<Doc<"messages">, "given" | "pagesOf">[],
): Promise<GivenPage[]> {
  const { project } = sure(await ctx.db.get(thread));
  const books = await booksOf(ctx, project);
  const given = await Promise.all(
    sentWith.map(async ({ given, pagesOf: concept }) => {
      if (given || !concept) return given ?? [];
      // It was sent before the app kept a list, and so before a Source could be chosen.
      const taught = await ctx.db.get(concept);
      return taught ? (await pagesOf(ctx, taught, await sourcesUsed(ctx, taught, { byChoice: false }))).map(asGiven) : [];
    }),
  );
  const once = new Map(given.flat().map((one) => [`${one.source} ${one.page}`, one]));
  const pages = await Promise.all([...once.values()].map(({ source, page }) => pageOf(ctx, source, page)));
  const nameOf = placeNamer(ctx);
  const known = await Promise.all(
    pages.map(async (page) => {
      if (!page) return [];
      const { source, n, printed, text, vision, earlier = [] } = page;
      const book = books.find((one) => one.source._id === source);
      // Pages of a removed Source are there until they are cleared.
      if (!book) return [];
      const texts = vision ? [vision.text, text, ...earlier] : [text];
      return [{ source, tag: book.tag, n, printed, heading: await nameOf(page), texts }];
    }),
  );
  return known.flat();
}

/** Pages as the tutor gets them, with the best text there is now. */
export async function asTaught(ctx: QueryCtx, project: Id<"projects">, pages: Doc<"pages">[]): Promise<TaughtPage[]> {
  const tagOf = await tagsOf(ctx, project);
  const nameOf = placeNamer(ctx);
  return await Promise.all(
    pages.map(async (page) => ({
      tag: tagOf(page.source),
      printed: page.printed,
      heading: await nameOf(page),
      text: bestText(page).text,
    })),
  );
}

export function asGiven({ source, n }: Doc<"pages">) {
  return { source, page: n };
}
