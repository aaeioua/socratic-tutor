/** How tutoring is going, worked out from the log alone. */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery } from "./_generated/server";
import { allConceptsOf } from "./concepts";
import { countingOf } from "./edits";
import { requireOwner } from "./owner";
import { FIRST_GAP, LATER_GAPS, reviewsFrom, verdictOn } from "./reviewDates";
import type { Reviewed } from "./reviewDates";
import schema, { change } from "./schema";
import { timeZoneOf } from "./settings";

const READ_AT_ONCE = 1000;
// Convex allows 16 MiB, and a record has 1 MiB at most.
const BYTES_AT_ONCE = 8 * 1024 * 1024;

const { at, entry } = schema.tables.log.validator.fields;
const [result, , correction, ending] = entry.members;
const { part, kind, outcome, values } = result.fields;
const { parts: partsNow } = schema.tables.concepts.validator.fields;
const concept = v.id("concepts");
const ofLog = { _id: v.id("log"), concept, at };
const { says, parts } = correction.fields;
const { by } = ending.fields;

/** What the measures need of an entry in the log. */
const noted = v.union(
  v.object({
    type: v.literal("result"),
    ...ofLog,
    part,
    kind,
    outcome,
    values,
    isRightUnaided: v.boolean(),
    replySeen: v.boolean(),
  }),
  v.object({ type: v.literal("correction"), ...ofLog, says, parts }),
  v.object({
    type: v.literal("withdrawal"),
    ...ofLog,
    result: v.id("log"),
    // The tutor admitted a mistake. Otherwise the Learner edited the message, or said that its photo was misread.
    isAdmitted: v.boolean(),
  }),
  v.object({ type: v.literal("ending"), ...ofLog, part, by }),
  v.object({ type: v.literal("edit"), ...ofLog, change }),
  v.object({ type: v.literal("undo"), ...ofLog, edit: v.id("log") }),
);
type Noted = Infer<typeof noted>;

const share = v.object({ count: v.number(), of: v.number() });
const measures = v.object({
  // Of the answers on a Part that was Due 7 days after it was passed, but not after a miss.
  firstReviews: v.object({
    ...share.fields,
    verdict: v.union(v.literal("too_early"), v.literal("too_few"), v.literal("enough")),
  }),
  // The same after each of the longer gaps, in days.
  laterReviews: v.array(v.object({ gap: v.number(), ...share.fields })),
  // Of the next questions on a Part that gave a result after it was explained in full.
  passedAfterExplanation: share,
  // Both of the questions that ended.
  justTellMe: share,
  limitReached: share,
  // Of all results.
  withdrawn: share,
});

/** The measures over all of the owner's Projects. It is an action, because one query can't read the whole log. */
export const get = action({
  args: {},
  returns: measures,
  handler: async (ctx) => {
    await requireOwner(ctx);
    const log: Noted[] = [];
    const reviews: Reviewed[] = [];
    for (const { _id: project } of await ctx.runQuery(api.projects.list)) {
      const ofProject: Noted[] = [];
      let cursor: string | null = null;
      do {
        const some: Some = await ctx.runQuery(internal.measures.someOfLog, { project, cursor });
        ofProject.push(...some.entries);
        cursor = some.next;
      } while (cursor !== null);
      const { timeZone, concepts }: Needed = await ctx.runQuery(internal.measures.neededForReviews, { project });
      const logs = Map.groupBy(ofProject, (one) => one.concept);
      const origins = new Map(
        ofProject.flatMap((one) => (one.type === "edit" && one.change.does === "split" ? [[one.change.other, one.concept]] : [])),
      );
      for (const { _id, parts } of concepts) {
        const counting = countingOf(_id, parts, withFamily(_id, logs, origins));
        reviews.push(...reviewsFrom(counting.parts, counting.log, timeZone));
      }
      for (const one of ofProject) log.push(one);
    }
    return { ...reviewMeasuresFrom(reviews), ...measuresFrom(log) };
  },
});

/** What was logged on a Concept, on those merged into it and on what it was split off, oldest first. */
function withFamily(concept: Id<"concepts">, logs: Map<Id<"concepts">, Noted[]>, origins: Map<Id<"concepts">, Id<"concepts">>) {
  const members = new Set([concept]);
  // A set goes on to what is added to it on the way.
  for (const id of members) {
    const origin = origins.get(id);
    if (origin) members.add(origin);
    for (const entry of logs.get(id) ?? []) if (entry.type === "edit" && entry.change.does === "merge") members.add(entry.change.other);
  }
  const all = [...members].flatMap((id) => logs.get(id) ?? []);
  return members.size === 1 ? all : all.toSorted((a, b) => a.at - b.at);
}

const needed = v.object({ timeZone: v.string(), concepts: v.array(v.object({ _id: concept, parts: partsNow })) });
type Needed = Infer<typeof needed>;

/** What the dates of a Project's Reviews go by, besides the log: its Concepts with their Parts, and the Learner's time zone. */
export const neededForReviews = internalQuery({
  args: { project: v.id("projects") },
  returns: needed,
  handler: async (ctx, { project }) => {
    const owner = (await ctx.db.get(project))?.owner;
    // It has been deleted since the count began.
    if (owner === undefined) return { timeZone: "UTC", concepts: [] };
    // Also the deleted ones, because their answers still say how the tutoring went.
    const concepts = await allConceptsOf(ctx, project);
    return {
      timeZone: await timeZoneOf(ctx.db, owner),
      // What was logged on a merged one counts with the one that it is part of now.
      concepts: concepts.filter(({ merged }) => !merged).map(({ _id, parts }) => ({ _id, parts })),
    };
  },
});

const some = v.object({ entries: v.array(noted), next: v.union(v.string(), v.null()) });
type Some = Infer<typeof some>;

/** Some of a Project's log, oldest entry first. There is nothing in one that has been deleted since the count began. */
export const someOfLog = internalQuery({
  args: { project: v.id("projects"), cursor: v.union(v.string(), v.null()) },
  returns: some,
  handler: async (ctx, { project, cursor }) => {
    if (!(await ctx.db.get(project))) return { entries: [], next: null };
    const { page, isDone, continueCursor } = await ctx.db
      .query("log")
      .withIndex("by_project", (q) => q.eq("project", project))
      .paginate({ numItems: READ_AT_ONCE, maximumBytesRead: BYTES_AT_ONCE, cursor });
    const entries = page.flatMap(({ _id, concept, at, entry }): Noted[] => {
      if (!concept) return [];
      switch (entry.type) {
        case "result":
          // Straight after an explanation, a right answer doesn't count for the Concept, but it is one.
          return [
            {
              type: entry.type,
              _id,
              concept,
              at,
              part: entry.part,
              kind: entry.kind,
              outcome: entry.outcome,
              values: entry.values,
              isRightUnaided: entry.kind === "right" && entry.helped === false,
              replySeen: entry.replySeen === true,
            },
          ];
        case "withdrawal":
          return [{ type: entry.type, _id, concept, at, result: entry.result, isAdmitted: entry.by === undefined }];
        case "ending":
          return [{ type: entry.type, _id, concept, at, part: entry.part, by: entry.by }];
        case "correction":
          return [{ type: entry.type, _id, concept, at, says: entry.says, parts: entry.parts }];
        case "edit":
          return [{ type: entry.type, _id, concept, at, change: entry.change }];
        case "undo":
          return [{ type: entry.type, _id, concept, at, edit: entry.edit }];
        default:
          return [];
      }
    });
    return { entries, next: isDone ? null : continueCursor };
  },
});

function reviewMeasuresFrom(reviews: Reviewed[]) {
  const after = (gap: Reviewed["gap"]) => {
    const some = reviews.filter((one) => one.gap === gap);
    return { count: some.filter(({ isPassed }) => isPassed).length, of: some.length };
  };
  const first = after(FIRST_GAP);
  return {
    firstReviews: { ...first, verdict: verdictOn(first) },
    laterReviews: LATER_GAPS.map((gap) => ({ gap, ...after(gap) })),
  };
}

/** Works out the others from a log that has each Project's entries in the order of time. */
function measuresFrom(all: Noted[]) {
  const withdrawnAs = ({ isAdmitted }: { isAdmitted: boolean }) =>
    new Set<Id<"log">>(all.flatMap((entry) => (entry.type === "withdrawal" && entry.isAdmitted === isAdmitted ? [entry.result] : [])));
  // What came of a message that was edited, and the result of a misread photo, are as if they had never been.
  const undone = withdrawnAs({ isAdmitted: false });
  const log = all.filter((entry) => entry.type === "withdrawal" || !undone.has(entry._id));
  const withdrawn = withdrawnAs({ isAdmitted: true });
  const results = log.flatMap((entry) => (entry.type === "result" ? [entry] : []));
  const endings = log.flatMap((entry) => (entry.type === "ending" ? [entry.by] : []));
  const endedBy = (by: Infer<typeof ending>["by"]) => ({ count: endings.filter((one) => one === by).length, of: endings.length });

  const passedAfter: boolean[] = [];
  // The Parts explained in full that no question has given a result on since.
  const explained = new Set<string>();
  for (const entry of log) {
    if (entry.type === "ending" && entry.by !== "answer") explained.add(entry.part);
    if (entry.type === "result" && !withdrawn.has(entry._id) && !entry.replySeen && explained.delete(entry.part)) passedAfter.push(entry.isRightUnaided);
  }
  return {
    passedAfterExplanation: { count: passedAfter.filter(Boolean).length, of: passedAfter.length },
    justTellMe: endedBy("just_tell_me"),
    limitReached: endedBy("limit"),
    withdrawn: { count: withdrawn.size, of: results.length },
  };
}
