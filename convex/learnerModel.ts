/** The Learner Model in the database: the log, and where each Concept stands by it. */
import { compareValues, ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { isTaught } from "./bookList";
import { sure } from "./checks";
import { before, countingOf, lastEdit, wordsOfRemoved } from "./edits";
import type { Change, Counting } from "./edits";
import { valuesAt } from "./fitting";
import { standingFrom, STARTING } from "./mastery";
import type { Correction, Logged, Standing } from "./mastery";
import { conceptNow, mergesIn } from "./merges";
import { outcomesOn } from "./outcomes";
import { LEARNER, requireConcept, requireConceptOrDeleted, requireOwner } from "./owner";
import type { PartId } from "./policy";
import { reviewDatesFrom } from "./reviewDates";
import type { ReviewDate } from "./reviewDates";
import schema, { change, values } from "./schema";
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

/** An entry on a Concept, as all are but the refits and the Learner's choices on them. */
export type Entry = Doc<"log"> & {
  project: Id<"projects">;
  concept: Id<"concepts">;
  entry: Exclude<Doc<"log">["entry"], { type: "refit" | "choice" }>;
};
type Merges = Awaited<ReturnType<typeof mergesIn>>;

function isOnConcept(one: Doc<"log">): one is Entry {
  return one.concept !== undefined;
}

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

/**
 * Where a Concept stands, worked out from the log, with the answers behind each Part. Also a deleted one,
 * which may still be on the page. For a merged one, that of the Concept that it is part of now.
 */
export const get = query({
  args: { concept: v.id("concepts") },
  returns: v.object({
    status,
    estimate,
    // How many answers moved the estimate, since the last correction if there is one.
    counted: v.number(),
    // The values that these went by, each time they changed, oldest first. An answer from before the first fit or
    // choice went by the app's starting ones.
    values: v.array(values),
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
    const concept = await conceptNow(ctx, await requireConceptOrDeleted(ctx, owner, args.concept));
    const merges = await mergesIn(ctx, concept.project);
    const all = await logOn(ctx, concept);
    const log = hereIn(all, concept, merges);
    const own = log.filter((one) => one.concept === concept._id);
    const standing = standingOn(concept, all);
    const results = resultsIn(log).map((one) => ({ ...one, part: merges.partNow(one.part) }));
    const resultsOn = (id: PartId) =>
      results
        .filter(({ part }) => part === id)
        .map(({ _id, at, root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy }) => ({
          _id, at, root, question, answer, kind, outcome, replySeen, withdrawn, withdrawnBy,
        }));
    const last = lastEditIn(own);
    const latest = changesIn(own).at(-1);
    const corrections = log
      .flatMap(({ _id, at, entry }) => (entry.type === "correction" ? [{ _id: entry.copyOf ?? _id, at, says: entry.says }] : []))
      // Undoing a merge gave each of the two what the Learner had said of both. Merged again, they said it once.
      .filter((one, i, all) => all.findIndex(({ _id }) => _id === one._id) === i);
    const said = saidIn(countingOn(concept, all));
    const since = said.slice(said.findLastIndex((entry) => "says" in entry) + 1);
    const counted = since.flatMap((entry) => ("outcome" in entry && entry.outcome !== "not_counted" ? [entry] : []));
    const valuesOf = counted.map(({ values = STARTING }) => values);
    return {
      status: standing.status,
      estimate: standing.estimate,
      counted: counted.length,
      values: valuesOf.filter((one, i) => i === 0 || compareValues(one, valuesOf[i - 1]) !== 0),
      ownWord: standing.status === "mastered" && standing.onWord.length > 0,
      corrections,
      parts: partsShown(concept, standing).map((one) => ({ ...one, results: resultsOn(one.id) })),
      removed: [...wordsOfRemoved(changesIn(log))]
        .map(([id, text]) => ({ id, text, results: resultsOn(id) }))
        .filter(({ results }) => results.length > 0),
      lastEdit: last && { _id: last._id, change: last.change },
      dropped: await Promise.all(
        (latest && "dropped" in latest ? latest.dropped : []).map(async ({ link, concept, prerequisite }) => ({
          concept: merges.conceptNow(concept),
          prerequisite: merges.conceptNow(prerequisite),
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
      throw new ConvexError({ code: "NOT_READY", message: "This concept can't be corrected yet." });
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
  const { partNow } = await mergesIn(ctx, project);
  return new Set(log.flatMap(({ entry }) => (entry.type === "correction" ? entry.parts.map(partNow) : [])));
}

/** The answers and corrections that count for a Concept, oldest first, with those from before a merge. */
function saidIn({ log }: Counting): (Logged | Correction)[] {
  const place = log.findLastIndex((entry) => "joins" in entry);
  const last = log[place];
  const before = last && "joins" in last ? last.said : [];
  const isSaid = (entry: Counting["log"][number]) => "says" in entry || "outcome" in entry;
  return [...before, ...log.slice(place + 1).filter(isSaid)];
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
  const { outcome, withdrawn } = logged;
  const saved = await ctx.db.get(logged.concept);
  if (!saved) return undefined;
  const { holderNow, partNow } = await mergesIn(ctx, saved.project);
  const concept = sure(await ctx.db.get(holderNow(saved._id, logged.part)));
  const text = await wordsOfPart(ctx, concept, partNow(logged.part));
  if (text === undefined) return undefined;
  const hadPhoto = (await isFromPhoto(ctx, logged.answerFrom)) ? (true as const) : undefined;
  return { concept: concept._id, part: text, outcome, withdrawn, hadPhoto };
}

/** What a Part says, or said before the Learner removed it. */
async function wordsOfPart(ctx: QueryCtx, concept: Doc<"concepts">, part: PartId) {
  const now = concept.parts.find((one) => one.id === part);
  return now ? now.text : wordsOfRemoved(changesIn(await logNow(ctx, concept))).get(part);
}

/** Whether a photo came with any of the messages that an answer is made of. */
export async function isFromPhoto(ctx: QueryCtx, answerFrom: Id<"messages">[]) {
  const messages = await Promise.all(answerFrom.map((id) => ctx.db.get(id)));
  return messages.some((message) => message?.photos !== undefined);
}

/** What the log got from a reply, if anything. */
export async function resultOf(ctx: QueryCtx, reply: Id<"messages">) {
  const logged = await loggedBy(ctx, reply);
  // It is logged before the ending of its question.
  return logged[0] ? await asResult(ctx, logged[0]) : undefined;
}

/** Everything that a reply logged. */
async function loggedBy(ctx: QueryCtx, reply: Id<"messages">) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_message", (q) => q.eq("entry.message", reply))
    .take(MOST_LOGGED);
  return log.filter(isOnConcept);
}

/** A result with its Concept, and whether it was withdrawn. */
async function asResult(ctx: QueryCtx, { _id, concept, entry }: Entry) {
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
  for (const one of log.filter(isOnConcept)) {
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
  return new Set(results.flatMap((one) => (one?.entry.type === "result" ? [one.entry.questionId] : [])));
}

/** Whether an answer starts with these words as a model may copy them, or the reason that was given after it does. */
function startsWith(answer: string, words: string) {
  const plain = (text: string) => `${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
  return answer.split("\n\n").some((one) => plain(one).startsWith(plain(words)));
}

/**
 * The log of a Concept, oldest entry first, with those of all that were ever merged into it and of what it was
 * split off: where it stood at some time may go by one that has come apart from it since.
 */
export async function logOn(ctx: QueryCtx, concept: Doc<"concepts">) {
  const logs: Entry[] = [];
  const members = new Set([concept._id]);
  // A set goes on to what is added to it on the way.
  for (const id of members) {
    const own = await ownLog(ctx, id);
    const { split } = sure(await ctx.db.get(id));
    if (split) members.add(split.from);
    for (const change of changesIn(own)) if (change.does === "merge") members.add(change.other);
    logs.push(...own);
  }
  return inTime(logs);
}

/** Entries of several logs in one, oldest first. */
export function inTime(log: Entry[]) {
  return log.toSorted((a, b) => a.at - b.at || a._creationTime - b._creationTime);
}

/** Those entries of its log that are on what a Concept has now, or that the Learner has removed from it. */
function hereIn(log: Entry[], { _id }: Doc<"concepts">, { holderNow, membersOf }: Merges) {
  const members = membersOf(_id);
  return log.filter(({ concept, entry }) => {
    if (entry.type === "result") return holderNow(concept, entry.part) === _id;
    if (entry.type === "correction") return entry.parts.some((part) => holderNow(concept, part) === _id);
    return entry.type === "withdrawal" || members.includes(concept);
  });
}

async function logNow(ctx: QueryCtx, concept: Doc<"concepts">) {
  return hereIn(await logOn(ctx, concept), concept, await mergesIn(ctx, concept.project));
}

/** The entries that were logged on this very Concept. */
export async function ownLog(ctx: QueryCtx, concept: Id<"concepts">) {
  const log = await ctx.db
    .query("log")
    .withIndex("by_concept", (q) => q.eq("concept", concept))
    .order("desc")
    .take(MAX_ENTRIES);
  return log.toReversed().filter(isOnConcept);
}

/**
 * The Concept that a Part belongs to by itself, whichever has it now. That is another one if it came by a
 * merge or a split, also by one that has been undone since.
 */
export async function ownerOf(ctx: QueryCtx, concept: Doc<"concepts">, part: PartId, until = Infinity): Promise<Doc<"concepts">> {
  const { split } = concept;
  if (split?.parts.includes(part)) return await ownerOf(ctx, sure(await ctx.db.get(split.from)), part, split.at);
  const merge = (await ownLog(ctx, concept._id))
    .flatMap(({ at, entry }) => (at < until && entry.type === "edit" && entry.change.does === "merge" ? [{ at, ...entry.change }] : []))
    .findLast(({ parts }) => parts.some(({ id }) => id === part));
  return merge ? await ownerOf(ctx, sure(await ctx.db.get(merge.other)), part, merge.at) : concept;
}

function resultsIn(log: Entry[]) {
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
  const { familyOf, isOn, partNow } = await mergesIn(ctx, concept.project);
  const onEach = await Promise.all(
    familyOf(concept._id).map((id) =>
      ctx.db
        .query("messages")
        .withIndex("by_asked", (q) => q.eq("asked.concept", id))
        .order("desc")
        .take(MAX_ASKED),
    ),
  );
  const own = onEach.flat().filter(({ asked }) => asked && isOn(concept._id, asked));
  const replies = own.toSorted((a, b) => b._creationTime - a._creationTime).slice(0, MAX_ASKED);
  const went = new Map<string, Omit<AskedOnConcept, "question">>();
  for (const { root, question, part, kind, outcome, withdrawn } of resultsIn(await logNow(ctx, concept))) {
    if (withdrawn) continue;
    for (const one of [root, question]) if (one !== undefined) went.set(one, { part: partNow(part), went: { kind, outcome } });
  }
  // These are the last ones, so they go to the end, with how they went.
  for (const { asked } of replies.toReversed()) {
    if (!asked) continue;
    const how = went.get(asked.question);
    went.delete(asked.question);
    went.set(asked.question, { ...how, part: how?.part ?? (asked.part && partNow(asked.part)) });
  }
  return [...went].slice(-MAX_ASKED).map(([question, about]) => ({ question, ...about }));
}

/**
 * Where a Concept stands after its log. One that was read back to an earlier time needs the Concept as it was then,
 * and an edit that isn't made yet needs it as it would be after that.
 */
export function standingOn(concept: Doc<"concepts">, log: Entry[], next?: Change) {
  const entries = log.map(flat);
  const edit = next && { _id: "next", concept: concept._id, at: Infinity, type: "edit" as const, change: next };
  const counting = countingOf(concept._id, concept.parts, edit ? [...entries, edit] : entries);
  return standingFrom(counting.parts, counting.log);
}

/** A Concept as it was before the Learner's edits from this time on, and its log until then. */
export function asOf(concept: Doc<"concepts">, log: Entry[], time: number) {
  const [then, since] = [log.filter((one) => one._creationTime < time), log.filter((one) => one._creationTime >= time)];
  const own = since.filter((one) => one.concept === concept._id);
  return { concept: { ...concept, ...before(concept, changesIn(own)) }, log: then };
}

/** What the Learner changed on a Concept, also by undoing, oldest first. */
function changesIn(log: Entry[]) {
  return log.flatMap(({ entry }) => (entry.type === "edit" || entry.type === "undo" ? [entry.change] : []));
}

function partIds({ parts }: Doc<"concepts">) {
  return parts.map(({ id }) => id);
}

/** What a Concept goes by: the Parts that it had when its log began, and what counts of that. */
function countingOn({ _id, parts }: Doc<"concepts">, log: Entry[]) {
  return countingOf(_id, parts, log.map(flat));
}

function flat({ _id, _creationTime: loggedAt, concept, at, entry }: Entry) {
  return { _id, concept, at, loggedAt, ...entry };
}

/** The edit of a Concept that can be undone now, from its own log. */
export function lastEditIn(log: Entry[]) {
  return lastEdit(log.map(flat));
}

/** A Concept's Parts in its order, each with its state. */
export function partsShown({ parts }: Pick<Doc<"concepts">, "parts">, standing: Standing): Infer<typeof partShown>[] {
  return parts.map(({ id, text }, i) => ({
    id,
    text,
    state: standing.parts[i]?.state ?? "untouched",
    onWord: standing.onWord.includes(id),
  }));
}

/**
 * Saves again where every Concept stands, and the answers that the values are
 * fitted to, a few at a time. It runs on each start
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
    const merges = new Map<Id<"projects">, Merges>();
    for (const concept of page) {
      const { project } = concept;
      const ofProject = merges.get(project) ?? (await mergesIn(ctx, project));
      merges.set(project, ofProject);
      await saveStanding(ctx, concept, ofProject);
    }
    if (!isDone) await ctx.scheduler.runAfter(0, internal.learnerModel.rebuild, { cursor: continueCursor });
    // Only once every Concept has its answers, which an older version didn't save. A fit may also have been cut short.
    else await ctx.scheduler.runAfter(0, internal.fitting.refit, { owner: LEARNER });
    return null;
  },
});

/** Adds the result of an answer to the log, with the time when that was given. */
export async function logResult(
  ctx: MutationCtx,
  concept: Doc<"concepts">,
  at: number,
  result: Omit<Infer<typeof resultEntry>, "type" | "values">,
) {
  const values = await valuesAt(ctx, concept.owner, at, result.model);
  await addToLog(ctx, await ownerOf(ctx, concept, result.part), at, { type: "result", ...result, values });
}

/** Notes how a question ended. It says nothing about the Concept, so where that stands isn't saved again. */
export async function logEnding(
  ctx: MutationCtx,
  concept: Doc<"concepts">,
  at: number,
  ending: Omit<Infer<typeof endingEntry>, "type">,
) {
  const { _id, owner, project } = await ownerOf(ctx, concept, ending.part);
  await ctx.db.insert("log", { owner, project, concept: _id, at, entry: { type: "ending", ...ending } });
}

/** Has a result count for nothing. It stays in the log. */
export async function withdraw(ctx: MutationCtx, { _id, concept }: Pick<Entry, "_id" | "concept">, by?: Infer<typeof withdrawnBy>) {
  const on = await ctx.db.get(concept);
  if (on) await addToLog(ctx, on, Date.now(), { type: "withdrawal", result: _id, by });
}

/** Withdraws everything that a reply logged and that still counts, because the message it answers was edited. */
export async function takeBack(ctx: MutationCtx, reply: Id<"messages">) {
  for (const entry of await loggedBy(ctx, reply)) {
    if (!(await withdrawalOf(ctx, entry._id))) await withdraw(ctx, entry, "edit");
  }
}

/** Adds an entry to the log, and saves where each Concept stands that it counts for. After a merge or a split, that can be others. */
export async function addToLog(ctx: MutationCtx, concept: Pick<Doc<"concepts">, "_id" | "owner" | "project">, at: number, entry: Entry["entry"]) {
  const { _id, owner, project } = concept;
  await ctx.db.insert("log", { owner, project, concept: _id, at, entry });
  const merges = await mergesIn(ctx, project);
  const outcomesChanged = [];
  for (const id of merges.affectedBy(_id)) outcomesChanged.push(await saveStanding(ctx, sure(await ctx.db.get(id)), merges));
  // On its own, because it reads every Concept.
  if (outcomesChanged.some(Boolean)) await ctx.scheduler.runAfter(0, internal.fitting.refit, { owner });
}

/** Returns whether the answers changed that the values are fitted to. */
export async function saveStanding(ctx: MutationCtx, concept: Doc<"concepts">, merges: Merges) {
  const log = await logOn(ctx, concept);
  const { status, estimate } = standingOn(concept, log);
  const timeZone = await timeZoneOf(ctx.db, concept.owner);
  const counting = countingOn(concept, log);
  const reviewDates = reviewDatesFrom(counting.parts, counting.log, timeZone);
  const outcomes = await outcomesFrom(ctx, concept, log, merges);
  const outcomesChanged = compareValues(outcomes, concept.outcomes) !== 0;
  if (
    status === concept.status &&
    estimate === concept.estimate &&
    isSame(reviewDates, concept.reviewDates ?? []) &&
    !outcomesChanged
  ) return false;
  await ctx.db.patch(concept._id, { status, estimate, reviewDates, outcomes });
  return outcomesChanged;
}

/** What the values are fitted to of a Concept and those merged into it, with a list for each. None if the Learner corrected any of it. */
async function outcomesFrom(ctx: QueryCtx, concept: Doc<"concepts">, log: Entry[], merges: Merges) {
  // The one that it is part of has them. An undo works them out again.
  if (concept.merged) return concept.outcomes;
  const ids = merges.membersOf(concept._id);
  // Also one on Parts that have all gone to another Concept since.
  if (log.some((one) => one.entry.type === "correction" && ids.includes(one.concept))) return undefined;
  const members = await Promise.all(ids.map(async (id) => sure(await ctx.db.get(id))));
  const outcomes = members.map((one) => outcomesOn(one, log.map(flat))).filter((some) => some.length > 0);
  return outcomes.length > 0 ? outcomes : undefined;
}

function isSame(some: ReviewDate[], others: ReviewDate[]) {
  return some.length === others.length && some.every(({ part, on }, i) => part === others[i]?.part && on === others[i].on);
}
