/** Which answers the values of an estimate are fitted to. Nothing here knows the database. */
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { sure } from "./checks";
import { countingOf } from "./edits";
import type { Logs } from "./edits";
import { startOf, withEntry } from "./mastery";
import type { counted } from "./schema";

/**
 * The passes and misses on a Concept, oldest first, up to the one that first mastered it. Later misses would
 * be taken for slips, because nothing is ever forgotten in this. Those from after it was merged or split
 * aren't among them either, and one that was split off has none.
 */
export function outcomesOn(
  { _id, parts, merged, split }: Pick<Doc<"concepts">, "_id" | "parts" | "merged" | "split">,
  log: Logs[],
): Infer<typeof counted>[] {
  if (split) return [];
  const counting = countingOf(_id, parts, log.filter(({ concept }) => concept === _id));
  const outcomes: Infer<typeof counted>[] = [];
  let standing = startOf(counting.parts);
  for (const entry of counting.log) {
    if ("joins" in entry || "splits" in entry || (merged && entry.at >= merged.at)) break;
    standing = withEntry(standing, entry);
    if ("outcome" in entry && entry.outcome !== "not_counted") {
      outcomes.push({ passed: entry.outcome === "pass", model: sure(entry.model), loggedAt: sure(entry.loggedAt) });
    }
    if (standing.status === "mastered") break;
  }
  return outcomes;
}
