/** How tutoring is going, worked out from the log alone. */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery } from "./_generated/server";
import { conceptsOf } from "./concepts";
import { requireOwner } from "./owner";
import { FIRST_GAP, LATER_GAPS, reviewsFrom, verdictOn } from "./reviewDates";
import type { Dated, Reviewed } from "./reviewDates";
import schema from "./schema";
import { timeZoneOf } from "./settings";

const READ_AT_ONCE = 1000;
// Convex allows 16 MiB, and a record has 1 MiB at most.
const BYTES_AT_ONCE = 8 * 1024 * 1024;

const { concept, at, entry } = schema.tables.log.validator.fields;
const [result, , correction, ending] = entry.members;
const { part, kind, outcome } = result.fields;
const { says, parts } = correction.fields;
const { by } = ending.fields;

/** What the measures need of an entry in the log. */
const noted = v.union(
  v.object({
    type: v.literal("result"),
    _id: v.id("log"),
    concept,
    at,
    part,
    kind,
    outcome,
    isRightUnaided: v.boolean(),
    replySeen: v.boolean(),
  }),
  v.object({ type: v.literal("correction"), _id: v.id("log"), concept, at, says, parts }),
  v.object({
    type: v.literal("withdrawal"),
    result: v.id("log"),
    // The tutor admitted a mistake. Otherwise the Learner edited the message, or said that its photo was misread.
    isAdmitted: v.boolean(),
  }),
  v.object({ type: v.literal("ending"), _id: v.id("log"), part, by }),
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
      const counting = Map.groupBy(countingIn(ofProject), (one) => one.concept);
      for (const { _id, parts } of concepts) reviews.push(...reviewsFrom(parts, counting.get(_id) ?? [], timeZone));
      for (const one of ofProject) log.push(one);
    }
    return { ...reviewMeasuresFrom(reviews), ...measuresFrom(log) };
  },
});

const needed = v.object({ timeZone: v.string(), concepts: v.array(v.object({ _id: concept, parts })) });
type Needed = Infer<typeof needed>;

/** What the dates of a Project's Reviews go by, besides the log: its Concepts with their Parts, and the Learner's time zone. */
export const neededForReviews = internalQuery({
  args: { project: v.id("projects") },
  returns: needed,
  handler: async (ctx, { project }) => {
    const owner = (await ctx.db.get(project))?.owner;
    // It has been deleted since the count began.
    if (owner === undefined) return { timeZone: "UTC", concepts: [] };
    const concepts = await conceptsOf(ctx, project);
    return {
      timeZone: await timeZoneOf(ctx.db, owner),
      concepts: concepts.map(({ _id, parts }) => ({ _id, parts: parts.map(({ id }) => id) })),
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
              isRightUnaided: entry.kind === "right" && entry.helped === false,
              replySeen: entry.replySeen === true,
            },
          ];
        case "withdrawal":
          return [{ type: entry.type, result: entry.result, isAdmitted: entry.by === undefined }];
        case "ending":
          return [{ type: entry.type, _id, part: entry.part, by: entry.by }];
        case "correction":
          return [{ type: entry.type, _id, concept, at, says: entry.says, parts: entry.parts }];
        default:
          return [];
      }
    });
    return { entries, next: isDone ? null : continueCursor };
  },
});

/** The results and corrections that the Concepts go by. */
function countingIn(log: Noted[]): (Dated & { concept: Id<"concepts"> })[] {
  const withdrawn = new Set(log.flatMap((entry) => (entry.type === "withdrawal" ? [entry.result] : [])));
  return log.flatMap((entry) =>
    (entry.type === "result" || entry.type === "correction") && !withdrawn.has(entry._id) ? [entry] : [],
  );
}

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
