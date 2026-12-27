/**
 * The rules for the Learner's edits of a Concept: what each one changes, and what taking it
 * back does. What they do to its status is in mastery.ts. Nothing here knows the database.
 */
import type { Infer } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { Correction, Logged } from "./mastery";
import type { PartId } from "./policy";
import type { Dated } from "./reviewDates";
import type { change } from "./schema";

export type Change = Infer<typeof change>;
/** Another Concept is merged into this one. */
type Merge = Extract<Change, { does: "merge" }>;
export type Pairs = Merge["pairs"];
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
    // Those without a pair are all kept.
    case "merge":
      return { name, parts: [...parts, ...movedBy(change)] };
    case "unmerge": {
      const moved = movedBy(change);
      return { name, parts: parts.filter(({ id }) => !moved.some((one) => one.id === id)) };
    }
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
    case "merge":
      return { ...change, does: "unmerge", dropped };
    case "unmerge":
      return { ...change, does: "merge", dropped };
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

/** The Parts that a merge adds: those of the other Concept that no pair has. */
export function movedBy({ parts, pairs }: Pick<Merge, "parts" | "pairs">) {
  return parts.filter(({ id }) => !pairs.some(({ part }) => part === id));
}

/** Which Part of the merged Concept one of the other's is now. */
export function partAfter(pairs: Pairs, part: PartId) {
  return pairs.find((pair) => pair.part === part)?.same ?? part;
}

/** An entry of a Concept's log. After a merge, those on the other's own Parts still go into the other's. */
type Logs = { _id: string; concept: Id<"concepts">; at: number } & (
  | ({ type: "result" } & Logged)
  | ({ type: "correction" } & Correction)
  | { type: "withdrawal"; result: string }
  | { type: "ending" }
  | { type: "edit"; change: Change }
  | { type: "undo"; edit: string }
);

/** The Concepts whose entries a Concept goes by, itself first, each with what its Parts are called there now. */
export type Members = Map<Id<"concepts">, (part: PartId) => PartId>;

/** Those in a log, which has the entries of all of them, oldest first, and none that were undone. */
function membersOf(concept: Id<"concepts">, left: Logs[]): Members {
  const members: Members = new Map([[concept, (part) => part]]);
  for (const entry of left) {
    if (entry.concept !== concept || entry.type !== "edit" || entry.change.does !== "merge") continue;
    addMembers(members, entry.change, left);
  }
  return members;
}

function addMembers(members: Members, { other, pairs }: Merge, left: Logs[]) {
  for (const [id, partIn] of membersOf(other, left)) members.set(id, (part) => partAfter(pairs, partIn(part)));
}

/** What counts for a Concept: the Parts that it had when its log began, and what came after. */
export type Counting = { parts: PartId[]; log: Dated[] };

/**
 * What a Concept with these Parts goes by. An edit that was undone is as if it had never been. So a
 * Part that is back has what it had, and what was answered on one that was only added by mistake
 * counts for nothing. The log has the entries of the Concepts merged into it too, oldest first.
 */
export function countingOf(concept: Id<"concepts">, partsNow: Editable["parts"], log: Logs[]): Counting {
  const withdrawn = new Set(log.flatMap((entry) => (entry.type === "withdrawal" ? [entry.result] : [])));
  const left = withoutUndone(log).filter(({ _id }) => !withdrawn.has(_id));
  const { parts, log: counted } = count(concept, partsNow, left);
  return { parts, log: counted };
}

type Placed = { place: number; entry: Logged | Correction };

/** With the answers and corrections alone, also of those merged into it, by their places in the log. */
function count(concept: Id<"concepts">, partsNow: Editable["parts"], left: Logs[]): Counting & { said: Placed[] } {
  const changes = left.flatMap((entry) => (entry.concept === concept && entry.type === "edit" ? [entry.change] : []));
  const parts = before({ name: "", parts: partsNow }, changes).parts.map(({ id }) => id);
  const everThere = new Set([
    ...parts,
    ...changes.flatMap((change) => {
      if (change.does === "add") return [change.part];
      return change.does === "merge" ? movedBy(change).map(({ id }) => id) : [];
    }),
  ]);
  const members: Members = new Map([[concept, (part) => part]]);
  const log: Dated[] = [];
  let said: Placed[] = [];
  for (const [place, entry] of left.entries()) {
    const partIn = members.get(entry.concept);
    if (!partIn) continue;
    if (entry.type === "result" || entry.type === "correction") {
      const now = inParts(entry, partIn);
      if ("part" in now && !everThere.has(now.part)) continue;
      log.push({ ...now, at: entry.at });
      said.push({ place, entry: now });
    }
    if (entry.type !== "edit" || entry.concept !== concept) continue;
    const { change, at } = entry;
    if (change.does !== "merge") {
      log.push({ ...change, at });
      continue;
    }
    const until = left.slice(0, place);
    const other = count(change.other, change.parts, until);
    const same = (part: PartId) => partAfter(change.pairs, part);
    const theirs = other.said.map(({ place, entry }) => ({ place, entry: inParts(entry, same) }));
    said = [...said, ...theirs].toSorted((a, b) => a.place - b.place);
    log.push({
      at,
      joins: { parts: other.parts, log: other.log },
      pairs: change.pairs,
      moved: movedBy(change).map(({ id }) => id),
      said: said.map(({ entry }) => entry),
    });
    addMembers(members, change, until);
  }
  return { parts, log, said };
}

/** An answer or a correction with other names for its Parts. */
export function inParts<Entry extends Logged | Correction>(entry: Entry, nameOf: (part: PartId) => PartId): Entry {
  if ("says" in entry) return { ...entry, parts: [...new Set(entry.parts.map(nameOf))] };
  return { ...entry, part: nameOf(entry.part) };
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
