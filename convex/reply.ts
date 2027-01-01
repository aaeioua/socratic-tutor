import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { isBookless } from "./bookList";
import { citationReader } from "./citations";
import type { Citation } from "./citations";
import { sure } from "./checks";
import { filesToDraw, pageDrawer } from "./figures";
import { asSent, historyOf, lookupsOf, messageFor, sizeOf } from "./history";
import { cancelRun, goOnWithPages, isAlive } from "./jobs";
import { ask, askForWhole, BrokeOff, ModelError, MOST_TOKENS, tokensIn } from "./model";
import { makeOffer } from "./missing";
import type { Payer, Problem, Which } from "./model";
import { modelFor, tutorReadsImages } from "./modelSettings";
import { lookUp as find } from "./lookups";
import { lookAfterReply } from "./openRouterKey";
import { imagesOf } from "./photos";
import { askedIn, judgeLine, judgementIn, lookupIn, MAX_LOOKUPS, missingIn, untilFind, visibleIn } from "./replyFormat";
import schema, { effortLevel, lookupKind, pagePicture, problem, which } from "./schema";
import { sleep } from "./sleep";
import { judgementOf, judgeRequestFor, pagesGiven, recordTurn, saveApart, threadFor } from "./turn";
import { goOnText, JUDGE_SYSTEM, SYSTEM } from "./tutorPrompt";

const { citations, photos, role } = schema.tables.messages.validator.fields;

const SAVE_EVERY_MS = 50;
// How soon a reply without new text finds out that it was stopped.
const LOOK_EVERY_MS = 500;
const CHECK_EVERY_MS = 2000;
// Gives an app that crashed the time to come back.
const START_AGAIN_AFTER_MS = 8000;
const MAX_ATTEMPTS = 3;
// Of the replies being written. Each can be long, and any others end when their Thread goes.
const MOST_DROPPED = 10;
// Of the same, when the app starts.
const MOST_CARRIED_ON = 10;

/** One try at a reply. A try that is over can't save anything any more. */
const attempt = v.object({ reply: v.id("messages"), attempt: v.number() });
type Attempt = Infer<typeof attempt>;

/**
 * Has an empty or cut-off reply written from its start. What a cut-off one says
 * stays, and it stays cut off, until the new text begins.
 */
export async function startReply(ctx: MutationCtx, reply: Id<"messages">, attempt = 1) {
  // Scheduled, so it carries on when the page closes.
  const run = await ctx.scheduler.runAfter(0, internal.reply.write, { reply, attempt });
  await ctx.db.patch(reply, { problem: undefined, writing: { attempt, run } });
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.reply.check, { reply, attempt });
}

/** Whether a reply is being written, or will be again by itself. */
export function isUnfinished({ status, writing }: Doc<"messages">) {
  return status === "writing" || writing !== undefined;
}

/**
 * Ends an unfinished reply where it is, because the Learner wants no more of it.
 * If it had judged their message, that counts.
 */
export async function stopReply(ctx: MutationCtx, reply: Doc<"messages">) {
  const { shown, sent, status, writing } = reply;
  // Not if that was only on the way to a lookup.
  const message = await messageFor(ctx, reply);
  // What begins a Review can't be judged, so without a word it hasn't begun.
  const judges = !message.beginsReview && !lookupIn(sent, lookedUpFor(reply)) && judgementIn(sent) !== undefined;
  if (shown.trim() === "" && !judges) {
    await leaveWaiting(ctx, reply);
  } else {
    // Nothing in a cut-off reply counts, until the one that replaces it has judged the message.
    const counts = judges || status !== "cut_off";
    const judgement = counts ? judgementOf(message, sent) : undefined;
    const { model, effort } = writing ?? {};
    const judged = judgement && { ...judgement, model: model ?? "unknown", effort };
    if (counts) await recordTurn(ctx, message, { reply, judged, stopped: true });
    else await ctx.db.patch(reply._id, NO_LOOKUPS);
    // Without the question that it may have been about to ask, because that isn't open.
    const kept = judged ? `${judgeLine(judged)}\n${shown}` : shown;
    await ctx.db.patch(reply._id, {
      sent: kept,
      judged,
      status: "stopped",
      model,
      effort,
      writing: undefined,
    });
  }
  // A Concept may have been split while the reply was written, or a merge undone.
  await saveApart(ctx, sure(await ctx.db.get(reply.thread)));
  await goOnWithPages(ctx);
}

/** Ends the replies that are being written in a deleted Project. Nothing of them counts any more. */
export const drop = internalMutation({
  args: { project: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const unfinished = await ctx.db
      .query("messages")
      .withIndex("by_writing", (q) => q.gt("writing.attempt", undefined))
      .take(MOST_DROPPED);
    for (const { _id, thread, writing } of unfinished) {
      if ((await ctx.db.get(thread))?.project !== project) continue;
      await cancelRun(ctx, sure(writing).run);
      await ctx.db.delete(_id);
    }
    return null;
  },
});

/** What there is of a reply so far: as the model wrote it, and as the Learner sees it. */
type Written = { text: string; shown: string; citations: Citation[]; model?: string; effort?: Which["effort"]; waitsFor?: Problem };
const NOTHING: Written = { text: "", shown: "", citations: [] };
// What a try that came to nothing had looked up goes with it. The next one looks for itself.
const NO_LOOKUPS = { lookups: undefined, given: undefined, pagesOf: undefined };

/** Writes one reply, from the Learner's message to its last word, and saves it as it grows. */
export const write = internalAction({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    let written = NOTHING;
    const stop = new AbortController();
    const onText = (soFar: Written) => {
      written = soFar;
    };
    const ending = askTutor(ctx, attempt, onText, stop.signal).catch(endingFrom);

    let saved = "";
    let savedAt = Date.now();
    for (;;) {
      const end = await Promise.race([ending, sleep(SAVE_EVERY_MS)]);
      if (end === null) return null;
      const { model, effort, waitsFor, ...reply } = written;
      if (end) {
        await ctx.runMutation(internal.reply.finish, { ...attempt, ...reply, end });
        return null;
      }
      if (reply.text === saved && Date.now() - savedAt < LOOK_EVERY_MS) continue;
      saved = reply.text;
      savedAt = Date.now();
      if (!(await ctx.runMutation(internal.reply.save, { ...attempt, ...reply, model, effort, waitsFor }))) {
        stop.abort();
        // Until what it was charged has been seen to.
        await ending;
        return null;
      }
    }
  },
});

/**
 * Has the model write the reply. It takes one request, one more for each time
 * the tutor looks something up first, and one more if the reply forgets to judge
 * the message. Returns null if this try is over.
 */
async function askTutor(
  ctx: ActionCtx,
  attempt: Attempt,
  onText: (soFar: Written) => void,
  signal: AbortSignal,
): Promise<Infer<typeof ending> | null> {
  const drawPages = pageDrawer(ctx);
  // Once, so that a change while it writes holds from the next message, or from the next try if this one breaks off.
  const tutor: Infer<typeof asked> | null = await ctx.runQuery(internal.reply.tutorFor, attempt);
  if (!tutor) return null;
  const { owner, project, readsImages, ...which } = tutor;
  const asker = { ctx, owner, spentOn: { project } };
  for (;;) {
    const thread: Infer<typeof soFar> | null = await ctx.runQuery(internal.reply.threadSoFar, attempt);
    if (!thread) return null;
    const { messages, lookedUp, given, files } = thread;
    const size = sizeOf(messages, readsImages);
    // Ollama counts for itself, and says how much is needed.
    if (which.provider !== "ollama" && size > MOST_TOKENS) throw new ModelError(tooLong(size), true);
    const read = citationReader(given);
    const drawn = await drawPages(messages.flatMap(({ pictures = [] }) => pictures), files);
    const withImages = await Promise.all(
      messages.map(async ({ pictures = [], photos = [], ...message }) => {
        if (!readsImages) return message;
        const images = [...pictures.flatMap(drawn), ...(await imagesOf(ctx, photos))];
        return images.length > 0 ? { ...message, images } : message;
      }),
    );

    let text = "";
    const { model } = await ask(
      asker,
      { job: "tutoring", ...which, system: SYSTEM, messages: withImages },
      (soFar, model) => {
        text = soFar;
        onText({ text, ...read(lookupIn(text, lookedUp) ? "" : visibleIn(text)), model, effort: which.effort });
      },
      signal,
      (waitsFor) => onText({ ...NOTHING, waitsFor }),
    );
    if (lookupIn(text, lookedUp)) {
      onText(NOTHING);
      if (!(await ctx.runMutation(internal.reply.lookUp, { ...attempt, text }))) return null;
    } else if (visibleIn(text).trim() === "" || judgementIn(text)) {
      return { model, effort: which.effort };
    } else {
      return { model, effort: which.effort, judged: await judgeApart(asker, attempt, which, signal) };
    }
  }
}

const asked = which.extend({ owner: v.string(), project: v.id("projects"), readsImages: v.boolean() });

/** The model that writes this reply, and judges the message if the reply doesn't. */
export const tutorFor = internalQuery({
  args: attempt,
  returns: v.union(v.null(), asked),
  handler: async (ctx, attempt) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    const thread = sure(await ctx.db.get(reply.thread));
    return { ...(await modelFor(ctx, thread, "tutoring")), owner: reply.owner, project: thread.project, readsImages: await tutorReadsImages(ctx, thread) };
  },
});

function tooLong(size: number): Problem {
  const [needed, most] = [Math.ceil(size / 1000) * 1000, MOST_TOKENS].map((n) => n.toLocaleString("en"));
  return { message: `This needs about ${needed} tokens, with the book's pages. The model takes ${most}.` };
}

/** Gives the tutor what it asked for in place of replying. Returns whether to go on. */
export const lookUp = internalMutation({
  args: { ...attempt.fields, text: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { text, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return false;
    const { status, lookups = [], given = [] } = reply;
    const before = lookedUpFor(reply);
    const lookup = sure(lookupIn(text, before));
    const thread = await threadFor(ctx, reply);
    const found = await find(ctx, thread, await messageFor(ctx, reply), reply, lookup);
    const isLast = lookups.length + 1 === MAX_LOOKUPS;
    const hasSearched = [...before, lookup.by].includes("search");
    const answer = `${found.answer}\n\n${goOnText({ isLast, hasSearched, isBookless: await isBookless(ctx, thread.project) })}`;
    await ctx.db.patch(reply._id, {
      lookups: [...lookups, { by: lookup.by, asked: untilFind(text), answer, pictures: found.pictures }],
      given: [...given, ...found.given],
      pagesOf: found.pagesOf ?? reply.pagesOf,
      sent: "",
      // A cut-off reply stays as it is until there is something to see.
      ...(status === "writing" && { shown: "", citations: [] }),
    });
    return true;
  },
});

/** Has a message judged by a request of its own, because the reply doesn't say how it was. */
async function judgeApart(asker: Payer, attempt: Attempt, which: Which, signal: AbortSignal) {
  const text: string | null = await asker.ctx.runQuery(internal.reply.judgeRequest, attempt);
  if (text === null) return undefined;
  const answer = await askForWhole(asker, "judging", which, { system: JUDGE_SYSTEM, text }, signal);
  // Without an answer, the reply stands and the message counts for nothing.
  const judgement = "reply" in answer ? judgementIn(answer.reply) : undefined;
  return judgement && "model" in answer ? { ...judgement, model: answer.model, effort: which.effort } : undefined;
}

export const judgeRequest = internalQuery({
  args: attempt,
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, attempt) => {
    const reply = await beingWritten(ctx, attempt);
    return reply && (await judgeRequestFor(ctx, await messageFor(ctx, reply), reply));
  },
});

const soFar = v.object({
  messages: v.array(v.object({ role, text: v.string(), pictures: v.optional(v.array(pagePicture)), photos })),
  // Those that pages can be drawn from.
  files: v.array(v.object({ source: v.id("sources"), file: v.id("_storage") })),
  // What the tutor has looked up already for this reply.
  lookedUp: v.array(lookupKind),
  // The pages it can cite.
  given: v.array(
    v.object({
      source: v.id("sources"),
      tag: v.optional(v.string()),
      n: v.number(),
      printed: v.string(),
      heading: v.optional(v.string()),
      texts: v.array(v.string()),
    }),
  ),
});

/** What the model is given: what it has of the Thread before the reply, and what was looked up for it. */
export const threadSoFar = internalQuery({
  args: attempt,
  returns: v.union(v.null(), soFar),
  handler: async (ctx, args) => {
    const reply = await beingWritten(ctx, args);
    if (!reply) return null;
    const history = await historyOf(ctx, reply.thread, reply);
    const { restart, messages } = history;
    return {
      messages: [...asSent(history), ...lookupsOf(reply)],
      files: await filesToDraw(ctx, sure(await ctx.db.get(reply.thread)).project),
      lookedUp: lookedUpFor(reply),
      given: await pagesGiven(ctx, reply.thread, [...(restart ? [restart] : []), ...messages, reply]),
    };
  },
});

/** The kinds of lookup that a reply has had already. */
function lookedUpFor({ lookups = [] }: Doc<"messages">) {
  return lookups.map(({ by }) => by);
}

/** Returns whether to go on writing. */
export const save = internalMutation({
  args: { ...attempt.fields, text: v.string(), shown: v.string(), citations, model: v.optional(v.string()), effort: v.optional(effortLevel), waitsFor: v.optional(problem) },
  returns: v.boolean(),
  handler: async (ctx, { text, shown, citations, model, effort, waitsFor, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (reply && text !== "" && (text !== reply.sent || reply.status !== "writing")) {
      await ctx.db.patch(reply._id, {
        sent: text,
        writing: { ...sure(reply.writing), model, effort, waitsFor },
        // Until there is something to see, a cut-off reply stays as it is.
        ...(shown.trim() !== "" && { shown, citations, status: "writing" }),
      });
    } else if (reply && reply.writing?.waitsFor?.message !== waitsFor?.message) {
      await ctx.db.patch(reply._id, { writing: { ...sure(reply.writing), waitsFor } });
    }
    return reply !== null;
  },
});

const ending = v.union(
  // How the message was judged is only there if the reply itself doesn't say so.
  which.extend({ judged: schema.tables.messages.validator.fields.judged }),
  v.object({ problem }),
  v.object({ brokeOff: v.literal(true) }),
);

export const finish = internalMutation({
  args: { ...attempt.fields, text: v.string(), shown: v.string(), citations, end: ending },
  returns: v.null(),
  handler: async (ctx, { text, shown, citations, end, ...attempt }) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    const thread = await ctx.db.get(reply.thread);
    const which = thread && (await modelFor(ctx, thread, "tutoring"));
    if (which) await lookAfterReply(ctx, reply.owner, which);
    // What waits for Ollama can go on, because it has just answered.
    if (which?.provider === "ollama" && "model" in end) await ctx.scheduler.runAfter(0, internal.ollamaAddress.isThere, { owner: reply.owner });
    if ("brokeOff" in end) await cutOff(ctx, reply, { shown, citations });
    else if ("problem" in end) await giveUp(ctx, reply, { shown, citations }, end.problem);
    else if (shown.trim() === "") {
      await giveUp(ctx, reply, { shown, citations }, { message: "The tutor's reply was empty." });
    } else {
      const { model, effort } = end;
      const message = await messageFor(ctx, reply);
      const judgement = judgementOf(message, text);
      const judged = judgement ? { ...judgement, model, effort } : end.judged;
      await recordTurn(ctx, message, { reply, judged, asked: askedIn(text) });
      await ctx.db.patch(reply._id, {
        shown,
        citations,
        sent: text,
        judged,
        status: "complete",
        model,
        effort,
        writing: undefined,
      });
      const missing = missingIn(text);
      if (missing) await makeOffer(ctx, reply, missing, citations ?? []);
      await goOnWithPages(ctx);
    }
    return null;
  },
});

/**
 * Looks in on a reply until it ends, because Convex doesn't repeat an action
 * that a restart cuts short. It does keep this appointment through a restart.
 */
export const check = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    const reply = await beingWritten(ctx, attempt);
    if (!reply) return null;
    if (await isAlive(ctx, sure(reply.writing).run)) {
      await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.reply.check, attempt);
    } else {
      await cutOff(ctx, reply, reply);
    }
    return null;
  },
});

/**
 * Has the replies written again whose writing is over without an end. They show as cut off
 * until then. An update or a restore isn't their fault, so it doesn't count as one of their tries.
 */
export async function carryOnReplies(ctx: MutationCtx) {
  for (const reply of await unfinishedReplies(ctx)) {
    const { attempt, run } = sure(reply.writing);
    if (!(await isAlive(ctx, run))) await writeAgainLater(ctx, reply, reply, attempt);
  }
}

/** Gives the tries at replies a new number, so that an action that still writes one can save nothing more. */
export async function endWriting(ctx: MutationCtx) {
  for (const { _id, writing } of await unfinishedReplies(ctx)) {
    const { attempt, ...rest } = sure(writing);
    await ctx.db.patch(_id, { writing: { ...rest, attempt: attempt + 1 } });
  }
}

function unfinishedReplies(ctx: QueryCtx) {
  return ctx.db
    .query("messages")
    .withIndex("by_writing", (q) => q.gt("writing.attempt", undefined))
    .take(MOST_CARRIED_ON);
}

export const startAgain = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, attempt) => {
    // Unless the Learner has stopped it meanwhile.
    if (await beingWritten(ctx, attempt)) await startReply(ctx, attempt.reply, attempt.attempt);
    return null;
  },
});

/** The reply, or null if this try at it is over, as it also is once the Thread has been deleted. */
async function beingWritten(ctx: QueryCtx, { reply: id, attempt }: Attempt) {
  const reply = await ctx.db.get(id);
  if (reply?.writing?.attempt !== attempt) return null;
  return (await ctx.db.get(reply.thread)) ? reply : null;
}

/** What the Learner sees of a reply. */
type Seen = Pick<Doc<"messages">, "shown" | "citations">;

/** Keeps what the Learner saw of a reply that a crash ended until a new one takes its place. */
async function cutOff(ctx: MutationCtx, reply: Doc<"messages">, seen: Seen) {
  const attempt = sure(reply.writing).attempt + 1;
  if (attempt > MAX_ATTEMPTS) {
    await giveUp(ctx, reply, seen, { message: `The reply broke off ${MAX_ATTEMPTS} times.` });
    return;
  }
  await writeAgainLater(ctx, reply, seen, attempt);
}

async function writeAgainLater(ctx: MutationCtx, reply: Doc<"messages">, seen: Seen, attempt: number) {
  const next = { reply: reply._id, attempt };
  const run = await ctx.scheduler.runAfter(START_AGAIN_AFTER_MS, internal.reply.startAgain, next);
  const { shown, citations } = seen.shown ? seen : reply;
  await ctx.db.patch(reply._id, {
    shown,
    citations,
    sent: shown,
    status: "cut_off",
    writing: { attempt, run },
    ...NO_LOOKUPS,
  });
}

/** Ends a reply that didn't reach its end. It keeps the last text it had. */
async function giveUp(ctx: MutationCtx, reply: Doc<"messages">, seen: Seen, problem: Problem) {
  const { shown, citations } = seen.shown.trim() === "" ? reply : seen;
  if (shown.trim() === "") {
    await leaveWaiting(ctx, reply, problem);
  } else {
    const end = { status: "cut_off" as const, problem, writing: undefined, ...NO_LOOKUPS };
    await ctx.db.patch(reply._id, { shown, citations, sent: shown, ...end });
  }
  await saveApart(ctx, sure(await ctx.db.get(reply.thread)));
  await goOnWithPages(ctx);
}

/** Takes the empty reply away, and puts the reason on the message it was for. */
async function leaveWaiting(ctx: MutationCtx, reply: Doc<"messages">, problem?: Problem) {
  const message = await messageFor(ctx, reply);
  await ctx.db.delete(reply._id);
  const lookupSize = reply.lookups && tokensIn(reply.lookups.flatMap(({ asked, answer }) => [asked, answer]), reply.lookups.flatMap(({ pictures = [] }) => pictures).length);
  await ctx.db.patch(message._id, { status: "waiting", problem, lookupSize });
}

function endingFrom(error: unknown): Infer<typeof ending> {
  if (error instanceof BrokeOff) return { brokeOff: true };
  if (error instanceof ModelError) return { problem: error.problem };
  console.error("Writing a reply failed:", error);
  return { problem: { message: "Something went wrong in the app." } };
}
