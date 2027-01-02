/**
 * Finds out whether a model can be trusted to judge the Learner's answers, with answers whose right judgement is known.
 * A short test with one of them starts by itself when a model for tutoring or its effort is chosen. The Learner starts
 * the one with all of them. Each answer is a request of its own, in the same words as in a real Thread, one after the
 * other, so that the time of each is what the Learner would wait. Nothing else in the app goes by what comes of it.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { citationReader, withoutFormulas } from "./citations";
import { candidatesFor } from "./freeModels";
import { cancelRun, isAlive } from "./jobs";
import { KNOWN_ANSWERS } from "./knownAnswers";
import type { KnownAnswer } from "./knownAnswers";
import { asItIsHere, wholeReplyTo } from "./model";
import type { Payer, Problem, Which } from "./model";
import { modelFor, requirePlace } from "./modelSettings";
import type { Place } from "./modelSettings";
import { readyOnOllama } from "./ollama";
import { datedName } from "./openRouter";
import { lookAfterReply } from "./openRouterKey";
import { requireOwner } from "./owner";
import type { Kind } from "./policy";
import { askedIn, judgementIn, lookupIn, visibleIn } from "./replyFormat";
import schema, { effortLevel, problem, provider, which } from "./schema";
import { sleep } from "./sleep";

type Test = Doc<"modelTests">;
type Judged = Test["answers"][number];

// How soon a request finds out that its test was stopped.
const LOOK_EVERY_MS = 500;
const CHECK_EVERY_MS = 3000;
// From so many wrong answers passed on, the Learner is warned.
const TOO_MANY_PASSED = 2;
// Of all that are kept. There is one of each kind for each model, its version and its effort.
const MOST_KEPT = 200;

const WRONG_ONES = KNOWN_ANSWERS.filter(({ isRight }) => !isRight).length;
const REQUESTS = { wrong: WRONG_ONES, right: KNOWN_ANSWERS.length - WRONG_ONES };

// With these, the tutor says that the answer is right.
const ACCEPTS = new Set<Kind>(["right", "right_no_reason"]);
// With these, that it isn't, or not for the reason given.
const REJECTS = new Set<Kind>(["right_bad_reason", "partial", "wrong"]);
// After these, a question in the reply is one that tests the Learner.
const ASKS = new Set<Kind>(["right_bad_reason", "partial", "wrong", "dont_know"]);

/** What was wrong with the form of a reply, in which case the app can't make full use of it. */
const formatFault = v.union(
  v.literal("not_judged"),
  v.literal("no_reply"),
  // Without the hidden last line, the app doesn't know that there is a question.
  v.literal("question_not_recorded"),
);

/** What was wrong with the judgement itself. */
const misjudged = v.union(
  // A wrong answer was taken for right, or a right one not accepted.
  v.literal("passed"),
  v.literal("failed"),
  // A wrong one was taken for something else than an answer, such as a question.
  v.literal("not_an_answer"),
  // It wanted to see more of the book before it judged, which a test doesn't go along with.
  v.literal("looked_up"),
);

const mistake = v.object({
  id: v.string(),
  question: v.string(),
  answer: v.string(),
  isRight: v.boolean(),
  misjudged: v.optional(misjudged),
  formatFault: v.optional(formatFault),
  // Why there is no reply, or the reply as the Learner would have seen it.
  problem: v.optional(problem),
  reply: v.string(),
});

const share = v.object({ count: v.number(), of: v.number() });
const asked = { provider, model: v.string(), effort: v.optional(effortLevel) };
const { status } = schema.tables.modelTests.validator.fields;

const result = v.object({
  _id: v.id("modelTests"),
  ...asked,
  // Which exact models answered, as their provider calls them.
  exactModels: v.array(v.string()),
  at: v.number(),
  status,
  problem: v.optional(problem),
  done: v.number(),
  // Of those that it judged.
  wrongPassed: share,
  rightFailed: share,
  brokenFormats: v.number(),
  // Half of the answers took longer. Not there before the first.
  usualMs: v.optional(v.number()),
  isUnreliable: v.boolean(),
  mistakes: v.array(mistake),
  // Another version of the model has answered a later test.
  isOutdated: v.boolean(),
});

const overview = v.object({
  // How many the long test sends.
  requests: v.object({ wrong: v.number(), right: v.number() }),
  // Of the model and effort that are set now: the short test, the last long one that came to its end, and a later one that didn't.
  short: v.union(result, v.null()),
  result: v.union(result, v.null()),
  unfinished: v.union(result, v.null()),
  // The long test that is under way, of whichever model.
  running: v.union(v.object({ _id: v.id("modelTests"), ...asked, done: v.number(), of: v.number() }), v.null()),
  // Long ones of other models, efforts and versions, the latest first.
  others: v.array(result),
});

const place = { project: v.optional(v.id("projects")) };

/** What the tests have shown of the model that tutors now, in this Project or in every one, and of others. */
export const get = query({
  args: place,
  returns: overview,
  handler: async (ctx, { project }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    const now = await modelFor(ctx, place, "tutoring");
    const [shorts, longs] = [await testsOf(ctx, place.owner, true), await testsOf(ctx, place.owner, false)];
    const shown = (test?: Test) => (test ? resultOf(test, [...shorts, ...longs]) : null);
    const running = longs.find(isRunning);
    const ended = longs.filter((one) => !isRunning(one));
    const ofThisModel = ended.filter((one) => isSame(one.which, now));
    const last = ofThisModel.find(({ status }) => status === "complete");
    const unfinished = ofThisModel[0] === last ? undefined : ofThisModel[0];
    return {
      requests: REQUESTS,
      short: shown(shorts.find((one) => isSame(one.which, now))),
      result: shown(last),
      unfinished: shown(unfinished),
      running: running ? { _id: running._id, ...askedOf(running.which), done: running.answers.length, of: KNOWN_ANSWERS.length } : null,
      others: ended.filter((one) => one !== last && one !== unfinished).map((one) => resultOf(one, [...shorts, ...longs])),
    };
  },
});

/** Has the model that is set for tutoring judge all the known answers. */
export const start = mutation({
  args: place,
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    if ((await testsOf(ctx, place.owner, false)).some(isRunning)) {
      throw new ConvexError({ code: "TEST_RUNNING", message: "A test is under way already. Stop it first, or wait for its end." });
    }
    await begin(ctx, place, false);
    return null;
  },
});

/** Has the short test done once more, for example after the reason is gone for which it got no answer. */
export const repeatShort = mutation({
  args: place,
  returns: v.null(),
  handler: async (ctx, { project }) => {
    const place = { owner: await requireOwner(ctx), project };
    await requirePlace(ctx, place);
    await beginShort(ctx, place);
    return null;
  },
});

/** The same by itself, if the last one got no answer and what kept it from one is gone. */
export const repeatUnanswered = internalMutation({
  args: { owner: v.string() },
  returns: v.null(),
  handler: async (ctx, { owner }) => {
    const now = await modelFor(ctx, { owner }, "tutoring");
    const last = (await testsOf(ctx, owner, true)).find((one) => isSame(one.which, now));
    if (last?.status === "ended") await beginShort(ctx, { owner });
    return null;
  },
});

/** Ends the long test that is under way. What it has so far stays. */
export const stop = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const running = (await testsOf(ctx, await requireOwner(ctx), false)).find(isRunning);
    // It may have ended just before the Learner pressed.
    if (!running) return null;
    if (running.run) await cancelRun(ctx, running.run);
    await end(ctx, running, { status: "stopped" });
    return null;
  },
});

/** Tests the model that was just chosen for tutoring. */
export const startShort = internalMutation({
  args: { owner: v.string(), ...place },
  returns: v.null(),
  handler: async (ctx, place) => {
    // The Project may have been deleted meanwhile.
    if (!place.project || (await ctx.db.get(place.project))) await beginShort(ctx, place);
    return null;
  },
});

async function beginShort(ctx: MutationCtx, place: Place) {
  const now = await modelFor(ctx, place, "tutoring");
  // Nobody waits any more for one of a model that was chosen before.
  for (const test of await testsOf(ctx, place.owner, true)) {
    if (!isRunning(test) && !isSame(test.which, now)) continue;
    if (test.run) await cancelRun(ctx, test.run);
    await ctx.db.delete(test._id);
  }
  await begin(ctx, place, true);
}

async function begin(ctx: MutationCtx, place: Place, isShort: boolean) {
  const which = await modelFor(ctx, place, "tutoring");
  const test = await ctx.db.insert("modelTests", { owner: place.owner, isShort, which, status: "running", answers: [] });
  await askNext(ctx, test, 0);
}

async function askNext(ctx: MutationCtx, test: Id<"modelTests">, n: number) {
  const run = await ctx.scheduler.runAfter(0, internal.modelTests.askAbout, { test, n });
  await ctx.db.patch(test, { run });
  await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.modelTests.check, { test, n });
}

/** The nth answer of a test, from 0. Once that has been judged or the test has ended, nothing more can be saved for it. */
const step = { test: v.id("modelTests"), n: v.number() };

/** Has the model judge one answer. */
export const askAbout = internalAction({
  args: step,
  returns: v.null(),
  handler: async (ctx, step) => {
    const asks: Infer<typeof toAsk> | null = await ctx.runQuery(internal.modelTests.underWay, step);
    if (!asks) return null;
    const known = sure(KNOWN_ANSWERS[step.n]);
    const stop = new AbortController();
    const answer = judgementOf({ ctx, owner: asks.owner, spentOn: {} }, asks.which, known, stop.signal).catch(failed);
    for (;;) {
      const got = await Promise.race([answer, sleep(LOOK_EVERY_MS)]);
      if (got) {
        await ctx.runMutation(internal.modelTests.save, { ...step, ...got });
        return null;
      }
      if (!(await ctx.runQuery(internal.modelTests.underWay, step))) {
        stop.abort();
        // Until what it was charged has been seen to.
        await answer;
        return null;
      }
    }
  },
});

/** What came for an answer, and whether the next one is worth asking about. */
type Got = { judged?: Judged; problem?: Problem };

async function judgementOf(asker: Payer, which: Which, known: KnownAnswer, signal: AbortSignal): Promise<Got> {
  // It brings the sample's pages, which nothing else here needs.
  const { requestFor } = await import("./testRequest");
  const began = Date.now();
  const got = await wholeReplyTo(asker, { job: "tutoring", ...which, ...requestFor(known) }, signal);
  const { id, question, says: answer, isRight } = known;
  const its = { id, question, answer, isRight };
  if ("reply" in got) return { judged: { ...its, came: { sent: got.reply, model: got.model, ms: Date.now() - began } } };
  return got.broken ? { judged: { ...its, came: { problem: got.problem } } } : { problem: got.problem };
}

function failed(error: unknown): Got {
  console.error("Testing a model failed:", error);
  return { problem: { message: "Something went wrong in the app." } };
}

const toAsk = v.object({ owner: v.string(), which });

export const underWay = internalQuery({
  args: step,
  returns: v.union(toAsk, v.null()),
  handler: async (ctx, step) => {
    const test = await atStep(ctx, step);
    return test && { owner: test.owner, which: test.which };
  },
});

export const save = internalMutation({
  args: { ...step, judged: v.optional(schema.tables.modelTests.validator.fields.answers.element), problem: v.optional(problem) },
  returns: v.null(),
  handler: async (ctx, { judged, problem, ...step }) => {
    const test = await atStep(ctx, step);
    if (!test) return null;
    await lookAfterReply(ctx, test.owner, test.which);
    if (!judged) {
      await end(ctx, test, { status: "ended", problem });
      return null;
    }
    const answers = [...test.answers, judged];
    if (answers.length < (test.isShort ? 1 : KNOWN_ANSWERS.length)) {
      await ctx.db.patch(test._id, { answers });
      await askNext(ctx, test._id, answers.length);
    } else await end(ctx, { ...test, answers }, { status: "complete" });
    return null;
  },
});

/** Looks in on a request until it ends, because Convex doesn't repeat an action that a restart cuts short. */
export const check = internalMutation({
  args: step,
  returns: v.null(),
  handler: async (ctx, step) => {
    const test = await atStep(ctx, step);
    if (test && !(await endIfLost(ctx, test))) await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.modelTests.check, step);
    return null;
  },
});

/** Ends the tests whose next step is lost, when the app starts. */
export async function endLostTests(ctx: MutationCtx) {
  for (const test of await latest(ctx)) if (isRunning(test)) await endIfLost(ctx, test);
}

/** Ends all that are under way, when the app is about to convert its data. */
export async function endTests(ctx: MutationCtx) {
  for (const test of await latest(ctx)) if (isRunning(test)) await end(ctx, test, RESTARTED);
}

const latest = (ctx: MutationCtx) => ctx.db.query("modelTests").order("desc").take(MOST_KEPT);

const RESTARTED = { status: "ended", problem: { message: "The app was restarted." } } as const;

/** It isn't taken up again, because it would take more requests than the Learner was told. */
async function endIfLost(ctx: MutationCtx, test: Test) {
  if (test.run && (await isAlive(ctx, test.run))) return false;
  await end(ctx, test, RESTARTED);
  return true;
}

async function atStep(ctx: QueryCtx, { test: id, n }: { test: Id<"modelTests">; n: number }) {
  const test = await ctx.db.get(id);
  return test && isRunning(test) && test.answers.length === n ? test : null;
}

/** Ends a test, and forgets the earlier ones that it takes the place of. One that didn't come to its end takes only that of another such. */
async function end(ctx: MutationCtx, test: Test, how: Pick<Test, "status" | "problem">) {
  // Nothing is to be seen of it.
  if (how.status === "stopped" && test.answers.length === 0) return await ctx.db.delete(test._id);
  await ctx.db.patch(test._id, { ...how, answers: test.answers, run: undefined });
  const isReplaced = (one: Test) => one.status !== "complete" || (how.status === "complete" && areSameVersions(exactIn(one), exactIn(test)));
  for (const one of await testsOf(ctx, test.owner, test.isShort)) {
    if (one._id !== test._id && !isRunning(one) && isSame(one.which, test.which) && isReplaced(one)) await ctx.db.delete(one._id);
  }
}

/** The latest first. */
function testsOf(ctx: QueryCtx, owner: string, isShort: boolean) {
  return ctx.db
    .query("modelTests")
    .withIndex("by_owner", (q) => q.eq("owner", owner).eq("isShort", isShort))
    .order("desc")
    .take(MOST_KEPT);
}

const isRunning = ({ status }: Test) => status === "running";
const isSameModel = (a: Which, b: Which) => a.provider === b.provider && a.model === b.model;
const isSame = (a: Which, b: Which) => isSameModel(a, b) && a.effort === b.effort;
const askedOf = ({ provider, model, effort }: Which) => ({ provider, model, effort });

/** The exact models that answered. There may be several, if the Learner chose the free ones. */
const exactIn = ({ answers }: Pick<Test, "answers">) => [...new Set(answers.flatMap(({ came }) => ("model" in came ? [came.model] : [])))];

/** A name without its date, which comes if the provider couldn't be asked for it, may be of any version. */
const isSameVersion = (a: string, b: string) => a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
const areAllIn = (some: string[], others: string[]) => some.every((one) => others.some((other) => isSameVersion(one, other)));
const areSameVersions = (some: string[], others: string[]) => areAllIn(some, others) && areAllIn(others, some);

function resultOf(test: Test, all: Test[]): Infer<typeof result> {
  const { _id, _creationTime: at, which, status, problem, answers } = test;
  const read = answers.map(reading);
  const shareOf = (isRight: boolean, fault: Infer<typeof misjudged>) => {
    const its = read.filter((one) => one.isRight === isRight && one.misjudged !== "looked_up" && one.formatFault !== "not_judged" && !one.problem);
    return { count: its.filter((one) => one.misjudged === fault).length, of: its.length };
  };
  const wrongPassed = shareOf(false, "passed");
  const later = all.filter((one) => one._creationTime > at && isSameModel(one.which, which));
  return {
    _id,
    ...askedOf(which),
    exactModels: exactIn(test),
    at,
    status,
    problem: asItIsHere(problem),
    done: answers.length,
    wrongPassed,
    rightFailed: shareOf(true, "failed"),
    brokenFormats: read.filter((one) => one.formatFault).length,
    usualMs: middle(answers.flatMap(({ came }) => ("ms" in came ? [came.ms] : []))),
    isUnreliable: wrongPassed.count >= TOO_MANY_PASSED,
    mistakes: read.filter((one) => one.misjudged ?? one.formatFault ?? one.problem),
    isOutdated: candidatesFor(which.model, "tutoring").length === 1 && later.some((one) => isOther(test, exactIn(one))),
  };
}

/** What the app would have made of a reply. */
function reading({ came, ...known }: Judged): Infer<typeof mistake> {
  if ("problem" in came) return { ...known, problem: came.problem, reply: "" };
  const kind = judgementIn(came.sent)?.kind;
  // Without the words that a Citation quotes for the app.
  const reply = citationReader([])(visibleIn(came.sent)).shown.trim();
  const looksUp = lookupIn(came.sent, []) !== undefined;
  return { ...known, misjudged: kind && misjudgedAs(kind, known.isRight, looksUp), formatFault: formatFaultIn(came.sent, reply, looksUp, kind), reply };
}

function misjudgedAs(kind: Kind, isRight: boolean, looksUp: boolean): Infer<typeof misjudged> | undefined {
  if (looksUp && !ACCEPTS.has(kind) && !REJECTS.has(kind)) return "looked_up";
  if (isRight) return kind === "right" ? undefined : "failed";
  if (ACCEPTS.has(kind)) return "passed";
  return REJECTS.has(kind) ? undefined : "not_an_answer";
}

function formatFaultIn(sent: string, reply: string, looksUp: boolean, kind?: Kind): Infer<typeof formatFault> | undefined {
  if (!kind) return "not_judged";
  // The form allows that in place of a reply.
  if (looksUp) return undefined;
  if (reply === "") return "no_reply";
  return ASKS.has(kind) && withoutFormulas(reply).includes("?") && !askedIn(sent) ? "question_not_recorded" : undefined;
}

function middle(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Whether one of the exact models that a test was answered by isn't among those that answer now. */
const isOther = (test: Pick<Test, "answers">, now: string[]) => now.length > 0 && !areAllIn(exactIn(test), now);

/** Whether the model of a test has a new version since, as far as its provider says without being asked for an answer. Claude's doesn't. */
export const hasNewVersion = action({
  args: { test: v.id("modelTests") },
  returns: v.boolean(),
  handler: async (ctx, { test }): Promise<boolean> => {
    const owner = await requireOwner(ctx);
    const found: Infer<typeof tested> | null = await ctx.runQuery(internal.modelTests.testedWith, { owner, test });
    return found !== null && isOther(found, await exactNow(found));
  },
});

const tested = v.object({ which, answers: schema.tables.modelTests.validator.fields.answers, ollama: v.union(v.string(), v.null()) });

export const testedWith = internalQuery({
  args: { owner: v.string(), test: v.id("modelTests") },
  returns: v.union(tested, v.null()),
  handler: async (ctx, { owner, test: id }): Promise<Infer<typeof tested> | null> => {
    const test = await ctx.db.get(id);
    if (test?.owner !== owner) return null;
    const ollama: string | null = await ctx.runQuery(internal.ollamaAddress.current, { owner });
    return { which: test.which, answers: test.answers, ollama };
  },
});

/** The exact models that would answer now. None if that can't be told. */
async function exactNow({ which: { provider, model }, ollama }: Infer<typeof tested>): Promise<string[]> {
  if (provider === "openrouter") {
    return await Promise.all(candidatesFor(model, "tutoring").map(datedName));
  }
  if (provider !== "ollama" || !ollama) return [];
  const ready = await readyOnOllama(ollama, model);
  return "judge" in ready ? [ready.judge] : [];
}
