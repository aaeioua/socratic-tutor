/** How tutoring is going, worked out from the log alone. */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery } from "./_generated/server";
import { requireOwner } from "./owner";
import schema from "./schema";

const READ_AT_ONCE = 1000;
// Convex allows 16 MiB, and a record has 1 MiB at most.
const BYTES_AT_ONCE = 8 * 1024 * 1024;

const ending = schema.tables.log.validator.fields.entry.members[3];
const { part, by } = ending.fields;

/** What the measures need of an entry in the log. */
const noted = v.union(
  v.object({ type: v.literal("result"), _id: v.id("log"), part, isPassed: v.boolean(), replySeen: v.boolean() }),
  v.object({ type: v.literal("withdrawal"), result: v.id("log"), isEdit: v.boolean() }),
  v.object({ type: v.literal("ending"), _id: v.id("log"), part, by }),
);
type Noted = Infer<typeof noted>;

const share = v.object({ count: v.number(), of: v.number() });
const measures = v.object({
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
    for (const { _id: project } of await ctx.runQuery(api.projects.list)) {
      let cursor: string | null = null;
      do {
        const some: Some = await ctx.runQuery(internal.measures.someOfLog, { project, cursor });
        log.push(...some.entries);
        cursor = some.next;
      } while (cursor !== null);
    }
    return measuresFrom(log);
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
    const entries = page.flatMap(({ _id, entry }): Noted[] => {
      switch (entry.type) {
        case "result":
          // Straight after an explanation, a right answer doesn't count for the Concept, but it is one.
          return [
            {
              type: entry.type,
              _id,
              part: entry.part,
              isPassed: entry.kind === "right" && entry.helped === false,
              replySeen: entry.replySeen === true,
            },
          ];
        case "withdrawal":
          return [{ type: entry.type, result: entry.result, isEdit: entry.by === "edit" }];
        case "ending":
          return [{ type: entry.type, _id, part: entry.part, by: entry.by }];
        default:
          return [];
      }
    });
    return { entries, next: isDone ? null : continueCursor };
  },
});

/** Works them out from a log that has each Project's entries in the order of time. */
function measuresFrom(all: Noted[]): Infer<typeof measures> {
  const withdrawnBy = (isEdit: boolean) =>
    new Set<Id<"log">>(all.flatMap((entry) => (entry.type === "withdrawal" && entry.isEdit === isEdit ? [entry.result] : [])));
  // What came of a message that was edited is as if it had never been.
  const edited = withdrawnBy(true);
  const log = all.filter((entry) => entry.type === "withdrawal" || !edited.has(entry._id));
  const withdrawn = withdrawnBy(false);
  const results = log.flatMap((entry) => (entry.type === "result" ? [entry] : []));
  const endings = log.flatMap((entry) => (entry.type === "ending" ? [entry.by] : []));
  const endedBy = (by: Infer<typeof ending>["by"]) => ({ count: endings.filter((one) => one === by).length, of: endings.length });

  const passedAfter: boolean[] = [];
  // The Parts explained in full that no question has given a result on since.
  const explained = new Set<string>();
  for (const entry of log) {
    if (entry.type === "ending" && entry.by !== "answer") explained.add(entry.part);
    if (entry.type === "result" && !withdrawn.has(entry._id) && !entry.replySeen && explained.delete(entry.part)) passedAfter.push(entry.isPassed);
  }
  return {
    passedAfterExplanation: { count: passedAfter.filter(Boolean).length, of: passedAfter.length },
    justTellMe: endedBy("just_tell_me"),
    limitReached: endedBy("limit"),
    withdrawn: { count: withdrawn.size, of: results.length },
  };
}
