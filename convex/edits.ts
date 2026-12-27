/**
 * The rules for the Learner's edits of a Concept: what each one changes, and what taking it
 * back does. What they do to its status is in mastery.ts. Nothing here knows the database.
 */
import type { Infer } from "convex/values";
import type { Correction, Logged } from "./mastery";
import type { PartId } from "./policy";
import type { Dated } from "./reviewDates";
import type { change } from "./schema";

export type Change = Infer<typeof change>;
/** What of a Concept can be edited. */
export type Editable = { name: string; parts: { id: PartId; text: string }[] };

/** A Concept after a change. */
export function changed({ name, parts }: Editable, change: Change): Editable {
  switch (change.does) {
    case "rename":
      return { name: change.to, parts };
    case "reword":
      return { name, parts: parts.map((one) => (one.id === change.part ? { id: one.id, text: change.to } : one)) };
    case "add":
      return { name, parts: parts.toSpliced(change.place, 0, { id: change.part, text: change.text }) };
    case "remove":
      return { name, parts: parts.filter(({ id }) => id !== change.part) };
    // What it needs isn't on the Concept itself, and a deleted one keeps all it has.
    case "link":
    case "unlink":
    case "delete":
    case "bring_back":
      return { name, parts };
  }
}

/** The links that the app dropped for a change. */
export type Dropped = Extract<Change, { does: "link" }>["dropped"];

/** The change that takes this one back. With links, the app may have to drop others for that. */
export function takingBack(change: Change, dropped: Dropped = []): Change {
  switch (change.does) {
    case "rename":
    case "reword":
      return { ...change, from: change.to, to: change.from };
    case "add":
      return { ...change, does: "remove" };
    case "remove":
      return { ...change, does: "add" };
    case "link":
      return { ...change, does: "unlink", dropped };
    case "unlink":
      return { ...change, does: "link", dropped };
    case "delete":
      return { does: "bring_back", dropped };
    case "bring_back":
      return { does: "delete", dropped };
  }
}

/** A Concept as it was before these changes, oldest first. */
export function before(concept: Editable, changes: Change[]): Editable {
  return changes.reduceRight((now, change) => changed(now, takingBack(change)), concept);
}

type Entry = { _id: string; type: string; edit?: string };

/** A log without the edits that were undone, and without the undoing. */
export function withoutUndone<One extends Entry>(log: One[]): One[] {
  const undone = new Set(log.flatMap(({ type, edit }) => (type === "undo" ? [edit] : [])));
  return log.filter(({ _id, type }) => type !== "undo" && !undone.has(_id));
}

/** The edit that is undone next: the latest that hasn't been. */
export function lastEdit<One extends Entry>(log: One[]) {
  return withoutUndone(log).findLast((one): one is Extract<One, { type: "edit" }> => one.type === "edit");
}

/** An entry of a Concept's log. */
type Logs = { _id: string; at: number } & (
  | ({ type: "result" } & Logged)
  | ({ type: "correction" } & Correction)
  | { type: "withdrawal"; result: string }
  | { type: "ending" }
  | { type: "edit"; change: Change }
  | { type: "undo"; edit: string }
);

/**
 * What a Concept with these Parts goes by: those that it had when its log began, and what counts
 * of that. An edit that was undone is as if it had never been. So a Part that is back has what
 * it had, and what was answered on one that was only added by mistake counts for nothing.
 */
export function countingOf(partsNow: Editable["parts"], log: Logs[]): { parts: PartId[]; log: Dated[] } {
  const withdrawn = new Set(log.flatMap((entry) => (entry.type === "withdrawal" ? [entry.result] : [])));
  const left = withoutUndone(log);
  const changes = left.flatMap((entry) => (entry.type === "edit" ? [entry.change] : []));
  const parts = before({ name: "", parts: partsNow }, changes).parts.map(({ id }) => id);
  const everThere = new Set([...parts, ...changes.flatMap((change) => (change.does === "add" ? [change.part] : []))]);
  return {
    parts,
    log: left.flatMap((entry): Dated[] => {
      if (entry.type === "edit") return [{ ...entry.change, at: entry.at }];
      if (withdrawn.has(entry._id)) return [];
      return entry.type === "correction" || (entry.type === "result" && everThere.has(entry.part)) ? [entry] : [];
    }),
  };
}

/** The Parts that these changes, oldest first, have left out, in the words that each had last. */
export function wordsOfRemoved(changes: Change[]) {
  const removed = new Map<PartId, string>();
  for (const change of changes) {
    if (change.does === "remove") removed.set(change.part, change.text);
    if (change.does === "add") removed.delete(change.part);
  }
  return removed;
}
