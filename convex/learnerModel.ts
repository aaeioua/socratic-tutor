/** The Learner Model in the database: the log, and where each Concept stands by it. */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { isTaught } from "./bookList";
import { before, countingOf, lastEdit, wordsOfRemoved } from "./edits";
import { messageFor } from "./history";
import { standingFrom } from "./mastery";
import type { Standing } from "./mastery";
import { requireConcept, requireConceptOrDeleted, requireOwner } from "./owner";
import type { PartId } from "./policy";
import { reviewDatesFrom } from "./reviewDates";
import type { ReviewDate } from "./reviewDates";
import schema, { change } from "./schema";
import { timeZoneOf } from "./settings";
import type { AskedBefore } from "./tutorPrompt";

// A Concept gets a few for each of its Parts, up to two a question, and corrections are made by hand, so this is
// only a limit on the work.
const MAX_ENTRIES = 2000;
// Few enough that their results fit into one transaction.
const REBUILT_AT_ONCE = 50;
// The last questions on a Concept that the tutor is told of.
const MAX_ASKED = 60;
// By one reply: a result and the ending of its question.
const MOST_LOGGED = 2;
// How far back a misjudged answer is looked for, in results of the Project.
const MAX_SEARCHED = 300;

const { status, estimate } = schema.tables.concepts.validator.fields;
const [resultEntry, withdrawalEntry, correctionEntry, endingEntry] = schema.tables.log.validator.fields.entry.members;
const { part, root, question, answer, kind, outcome, replySeen } = resultEntry.fields;
const { says } = correctionEntry.fields;
const { addedBy } = schema.tables.links.validator.fields;
const withdrawn = v.optional(v.literal(true));
// What the Learner did that withdrew it. Otherwise the tutor agreed that it had judged the answer wrongly.
const withdrawnBy = withdrawalEntry.fields.by;

/** A Part with where it stands. */
export const partShown = v.object({
  id: part,
  text: v.string(),
  state: v.union(v.literal("untouched"), v.literal("shown"), v.literal("shaky"), v.literal("passed")),
  // The Learner said that they know it, and no answer has counted since.
  onWord: v.boolean(),
});

// Oldest first.
const results = v.array(
  v.object({
    _id: v.id("log"), at: v.number(), root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy,
  }),
);

/** Where a Concept stands, worked out from the log, with the answers behind each Part. Also a deleted one, which may still be on the page. */
export const get = query({
  args: { concept: v.id("concepts") },
  returns: v.object({
    status,
    estimate,
    // How many answers moved the estimate, since the last correction if there is one.
    counted: v.number(),
    // It is mastered because the Learner said so, and answers haven't shown all of it since.
    ownWord: v.boolean(),
    // Oldest first.
    corrections: v.array(v.object({ _id: v.id("log"), at: v.number(), says })),
    parts: v.array(v.object({ ...partShown.fields, results })),
    // The Parts that the Learner removed after they had been asked about.
    removed: v.array(v.object({ id: part, text: v.string(), results })),
    // The edit that can be undone now.
    lastEdit: v.optional(v.object({ _id: v.id("log"), change })),
    // The links that the app dropped for the last edit or undo, because they would have closed a loop.
    dropped: v.array(v.object({ concept: v.id("concepts"), prerequisite: v.id("concepts"), addedBy })),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const concept = await requireConceptOrDeleted(ctx, owner, args.concept);
    const log = await logOn(ctx, concept);
    const standing = standingOn(concept, log);
    const all = resultsIn(log);
    const resultsOn = (id: PartId) =>
      all
        .filter(({ part }) => part === id)
        .map(({ _id, at, root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy }) => ({
          _id, at, root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy,
        }));
    const last = lastEditIn(log);
    const latest = changesIn(log).at(-1);
    const corrections = log.flatMap(({ _id, at, entry }) =>
      entry.type === "correction" ? [{ _id, at, says: entry.says }] : [],
    );
    const counting = countingOn(concept, log).log;
    const since = counting.slice(counting.findLastIndex((entry) => "says" in entry) + 1);
    return {
      status: standing.status,
      estimate: standing.estimate,
      counted: since.filter((entry) => "outcome" in entry && entry.outcome !== "not_counted").length,
      ownWord: standing.status === "mastered" && standing.onWord.length > 0,
      corrections,
      parts: partsShown(concept, standing).map((one) => ({ ...one, results: resultsOn(one.id) })),
      removed: [...wordsOfRemoved(changesIn(log))]
        .map(([id, text]) => ({ id, text, results: resultsOn(id) }))
        .filter(({ results }) => results.length > 0),
      lastEdit: last && { _id: last._id, change: last.change },
      dropped: await Promise.all(
        (latest && "dropped" in latest ? latest.dropped : []).map(async ({ link, concept, prerequisite }) => ({
          concept,
          prerequisite,
          addedBy: (await ctx.db.get(link))?.addedBy ?? "app",
        })),
      ),
    };
  },
});

/**
 * Puts the Learner's own word on a Concept in the log. It overrides every result
 * before it. A Thread on the Concept goes by it from the Learner's next message.
 */
export const correct = mutation({
  args: { concept: v.id("concepts"), says },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const concept = await requireConcept(ctx, owner, args.concept);
    if (!isTaught(concept)) {
      throw new ConvexError({ code: "NOT_READY", message: "This Concept can't be corrected yet." });
    }
    await addToLog(ctx, concept, Date.now(), { type: "correction", says: args.says, parts: partIds(concept) });
    return null;
  },
});

/** The Parts of every Concept in a Project that the Learner corrected after this time. */
export async function partsCorrected(ctx: QueryCtx, project: Id<"projects">, after: number) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_type", (q) => q.eq("project", project).eq("entry.type", "correction").gt("at", after))
    .order("desc")
    .take(MAX_ENTRIES);
  return new Set(log.flatMap(({ entry }) => (entry.type === "correction" ? entry.parts : [])));
}

/** What a line in the Thread says about a result. */
export const resultShown = v.object({
  concept: v.id("concepts"),
  part: v.string(),
  outcome,
  withdrawn,
  // A photo of the work came with the answer.
  hadPhoto: v.optional(v.literal(true)),
});

/** The result that a reply gave, with its Part in words. */
export async function resultFrom(ctx: QueryCtx, reply: Doc<"messages">) {
  if (!reply.judged) return undefined;
  const logged = await resultOf(ctx, reply._id);
  if (!logged) return undefined;
  const { concept, part: id, outcome, withdrawn } = logged;
  const text = await wordsOfPart(ctx, concept, id);
  if (text === undefined) return undefined;
  const hadPhoto = (await isFromPhoto(ctx, reply, logged.answer)) ? (true as const) : undefined;
  return { concept, part: text, outcome, withdrawn, hadPhoto };
}

/** What a Part says, or said before the Learner removed it. */
async function wordsOfPart(ctx: QueryCtx, id: Id<"concepts">, part: PartId) {
  const concept = await ctx.db.get(id);
  if (!concept) return undefined;
  const now = concept.parts.find((one) => one.id === part);
  return now ? now.text : wordsOfRemoved(changesIn(await logOn(ctx, concept))).get(part);
}

/** Whether a photo came with the answer that this reply gave a result for. */
export async function isFromPhoto(ctx: QueryCtx, reply: Doc<"messages">, answer: string) {
  const message = await messageFor(ctx, reply);
  if (message.photos) return true;
  // The message may only give the reason, or fill a gap. policy.ts puts the messages before it that belong to the answer in front.
  let rest = withoutLast(answer, message.shown);
  if (rest === undefined) return false;
  const earlier = ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", message.n))
    .order("desc");
  let isPart = false;
  for await (const { role, shown, photos, judged } of earlier) {
    if (role === "tutor") {
      // The reply asked for the rest of the answer. An aside in between may have the same words.
      isPart = judged?.kind === "right_no_reason" || judged?.kind === "unreadable";
      continue;
    }
    if (!isPart || (rest !== shown && !rest.endsWith(`\n\n${shown}`))) continue;
    if (photos) return true;
    rest = withoutLast(rest, shown);
    if (rest === undefined) return false;
  }
  return false;
}

/** What an answer has in front of the last of its messages, if anything. */
function withoutLast(answer: string, last: string) {
  return answer === last ? undefined : answer.slice(0, -`\n\n${last}`.length);
}

/** What the log got from a reply, if anything. */
export async function resultOf(ctx: QueryCtx, reply: Id<"messages">) {
  const logged = await loggedBy(ctx, reply);
  // It is logged before the ending of its question.
  return logged[0] ? await asResult(ctx, logged[0]) : undefined;
}

/** Everything that a reply logged. */
function loggedBy(ctx: QueryCtx, reply: Id<"messages">) {
  return ctx.db
    .query("log")
    .withIndex("by_message", (q) => q.eq("entry.message", reply))
    .take(MOST_LOGGED);
}

/** A result with its Concept, and whether it was withdrawn. */
async function asResult(ctx: QueryCtx, { _id, concept, entry }: Doc<"log">) {
  if (entry.type !== "result") return undefined;
  const withdrawal = await withdrawalOf(ctx, _id);
  return { ...entry, _id, concept, withdrawn: withdrawal && (true as const), withdrawnBy: withdrawal?.by };
}

async function withdrawalOf(ctx: QueryCtx, id: Id<"log">) {
  const withdrawal = await ctx.db
    .query("log")
    .withIndex("by_withdrawn", (q) => q.eq("entry.result", id))
    .first();
  return withdrawal?.entry.type === "withdrawal" ? withdrawal.entry : undefined;
}

/**
 * The result of a Thread that wasn't withdrawn and whose answer starts with these
 * words, or the last one if none are given. If several fit, it is the only one that
 * isn't a pass, because that is what a Learner disputes. Otherwise nobody can tell.
 * Nor can they if a photo that was misread gave one that fits, because that one may be meant.
 */
export async function misjudgedIn(ctx: QueryCtx, { _id: thread, project }: Doc<"threads">, words?: string) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_type", (q) => q.eq("project", project).eq("entry.type", "result"))
    .order("desc")
    .take(MAX_SEARCHED);
  const fitting = [];
  for (const one of log) {
    if (one.entry.type !== "result" || !one.entry.message) continue;
    if (words !== undefined && !startsWith(one.entry.answer, words)) continue;
    if ((await ctx.db.get(one.entry.message))?.thread !== thread) continue;
    const result = await asResult(ctx, one);
    if (result?.withdrawnBy === "misread") return undefined;
    if (!result || result.withdrawn) continue;
    if (words === undefined) return result;
    fitting.push(result);
  }
  if (fitting.length <= 1) return fitting[0];
  const notPassed = fitting.filter(({ outcome }) => outcome !== "pass");
  return notPassed.length === 1 ? notPassed[0] : undefined;
}

/**
 * The questions in a Project whose result was withdrawn as misjudged or misread. One that an edit
 * withdrew isn't among them, because the question may have another by now, and no text
 * for a restart was made since the first.
 */
export async function questionsWithdrawn(ctx: QueryCtx, project: Id<"projects">) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_type", (q) => q.eq("project", project).eq("entry.type", "withdrawal"))
    .order("desc")
    .take(MAX_ENTRIES);
  const withdrawn = log.flatMap(({ entry }) => (entry.type === "withdrawal" && entry.by !== "edit" ? [entry.result] : []));
  const results = await Promise.all(withdrawn.map((id) => ctx.db.get(id)));
  return new Set(results.flatMap((one) => (one?.entry.type === "result" ? [one.entry.root, one.entry.question] : [])));
}

/** Whether an answer starts with these words as a model may copy them, or the reason that was given after it does. */
function startsWith(answer: string, words: string) {
  const plain = (text: string) => `${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
  return answer.split("\n\n").some((one) => plain(one).startsWith(plain(words)));
}

/** The log of a Concept, oldest entry first. */
export async function logOn(ctx: QueryCtx, concept: Doc<"concepts">) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_concept", (q) => q.eq("concept", concept._id))
    .order("desc")
    .take(MAX_ENTRIES);
  return log.toReversed();
}

function resultsIn(log: Doc<"log">[]) {
  const withdrawals = new Map(log.flatMap(({ entry }) => (entry.type === "withdrawal" ? [[entry.result, entry]] : [])));
  return log.flatMap(({ _id, at, entry }) => {
    if (entry.type !== "result") return [];
    const withdrawal = withdrawals.get(_id);
    return [{ _id, at, ...entry, withdrawn: withdrawal && (true as const), withdrawnBy: withdrawal?.by }];
  });
}

/** A question with the Part it was on, unless that isn't known. */
type AskedOnConcept = AskedBefore & { part?: PartId };

/** The questions asked on a Concept in any Thread, and how each went if anything came of it. */
export async function askedOn(ctx: QueryCtx, concept: Doc<"concepts">): Promise<AskedOnConcept[]> {
  const replies = await ctx.db
    .query("messages")
    .withIndex("by_asked", (q) => q.eq("asked.concept", concept._id))
    .order("desc")
    .take(MAX_ASKED);
  const went = new Map<string, Omit<AskedOnConcept, "question">>();
  for (const { root, question, part, kind, outcome, withdrawn } of resultsIn(await logOn(ctx, concept))) {
    if (withdrawn) continue;
    for (const one of [root, question]) if (one !== undefined) went.set(one, { part, went: { kind, outcome } });
  }
  // These are the last ones, so they go to the end, with how they went.
  for (const { asked } of replies.toReversed()) {
    if (!asked) continue;
    const how = went.get(asked.question);
    went.delete(asked.question);
    went.set(asked.question, { ...how, part: how?.part ?? asked.part });
  }
  return [...went].slice(-MAX_ASKED).map(([question, about]) => ({ question, ...about }));
}

/** Where a Concept stands after its log. One that was read back to an earlier time needs the Concept as it was then. */
export function standingOn(concept: Doc<"concepts">, log: Doc<"log">[]) {
  const counting = countingOn(concept, log);
  return standingFrom(counting.parts, counting.log);
}

/** A Concept as it was before the Learner's edits from this time on, and its log until then. */
export function asOf(concept: Doc<"concepts">, log: Doc<"log">[], time: number) {
  const [then, since] = [log.filter((one) => one._creationTime < time), log.filter((one) => one._creationTime >= time)];
  return { concept: { ...concept, ...before(concept, changesIn(since)) }, log: then };
}

/** What the Learner changed on a Concept, also by undoing, oldest first. */
function changesIn(log: Doc<"log">[]) {
  return log.flatMap(({ entry }) => (entry.type === "edit" || entry.type === "undo" ? [entry.change] : []));
}

function partIds({ parts }: Doc<"concepts">) {
  return parts.map(({ id }) => id);
}

/** What a Concept goes by: the Parts that it had when its log began, and what counts of that. */
function countingOn({ parts }: Doc<"concepts">, log: Doc<"log">[]) {
  return countingOf(parts, log.map(flat));
}

function flat({ _id, at, entry }: Doc<"log">) {
  return { _id, at, ...entry };
}

/** The edit of a Concept that can be undone now, from its log. */
export function lastEditIn(log: Doc<"log">[]) {
  return lastEdit(log.map(flat));
}

/** A Concept's Parts in its order, each with its state. */
export function partsShown({ parts }: Doc<"concepts">, standing: Standing): Infer<typeof partShown>[] {
  return parts.map(({ id, text }, i) => ({
    id,
    text,
    state: standing.parts[i]?.state ?? "untouched",
    onWord: standing.onWord.includes(id),
  }));
}

/**
 * Saves again where every Concept stands, a few at a time. It runs on each start
 * of the app, because an older version may have logged results without doing so,
 * and when the Learner's time zone changes, because review dates go by it.
 */
export const rebuild = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor = null }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("concepts")
      .paginate({ numItems: REBUILT_AT_ONCE, cursor });
    for (const concept of page) await saveStanding(ctx, concept);
    if (!isDone) await ctx.scheduler.runAfter(0, internal.learnerModel.rebuild, { cursor: continueCursor });
    return null;
  },
});

/** Adds the result of an answer to the log, with the time when that was given. */
export async function logResult(
  ctx: MutationCtx,
  concept: Doc<"concepts">,
  at: number,
  result: Omit<Infer<typeof resultEntry>, "type">,
) {
  await addToLog(ctx, concept, at, { type: "result", ...result });
}

/** Notes how a question ended. It says nothing about the Concept, so where that stands isn't saved again. */
export async function logEnding(
  ctx: MutationCtx,
  { _id, owner, project }: Doc<"concepts">,
  at: number,
  ending: Omit<Infer<typeof endingEntry>, "type">,
) {
  await ctx.db.insert("log", { owner, project, concept: _id, at, entry: { type: "ending", ...ending } });
}

/** Has a result count for nothing. It stays in the log. */
export async function withdraw(ctx: MutationCtx, { _id, concept }: Pick<Doc<"log">, "_id" | "concept">, by?: Infer<typeof withdrawnBy>) {
  const on = await ctx.db.get(concept);
  if (on) await addToLog(ctx, on, Date.now(), { type: "withdrawal", result: _id, by });
}

/** Withdraws everything that a reply logged and that still counts, because the message it answers was edited. */
export async function takeBack(ctx: MutationCtx, reply: Id<"messages">) {
  for (const entry of await loggedBy(ctx, reply)) {
    if (!(await withdrawalOf(ctx, entry._id))) await withdraw(ctx, entry, "edit");
  }
}

/** Adds an entry to the log, and saves where the Concept stands after it. */
export async function addToLog(ctx: MutationCtx, concept: Doc<"concepts">, at: number, entry: Doc<"log">["entry"]) {
  const { _id, owner, project } = concept;
  await ctx.db.insert("log", { owner, project, concept: _id, at, entry });
  await saveStanding(ctx, concept);
}

async function saveStanding(ctx: MutationCtx, concept: Doc<"concepts">) {
  const log = await logOn(ctx, concept);
  const { status, estimate } = standingOn(concept, log);
  const timeZone = await timeZoneOf(ctx.db, concept.owner);
  const counting = countingOn(concept, log);
  const reviewDates = reviewDatesFrom(counting.parts, counting.log, timeZone);
  if (
    status === concept.status &&
    estimate === concept.estimate &&
    isSame(reviewDates, concept.reviewDates ?? [])
  ) return;
  await ctx.db.patch(concept._id, { status, estimate, reviewDates });
}

function isSame(some: ReviewDate[], others: ReviewDate[]) {
  return some.length === others.length && some.every(({ part, on }, i) => part === others[i]?.part && on === others[i].on);
}
