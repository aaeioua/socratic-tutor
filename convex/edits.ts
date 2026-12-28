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
/** Some Parts of this Concept go to a new one. */
type Split = Extract<Change, { does: "split" }>;
type Part = { id: PartId; text: string };
/** What of a Concept can be edited. */
export type Editable = { name: string; can: string; parts: Part[] };

/** A Concept after a change. */
export function changed({ name, can, parts }: Editable, change: Change): Editable {
  const now = partsAfter(parts, change);
  return { name: change.does === "rename" ? change.to : name, can: canAfter(can, parts, change, now), parts: now };
}

function partsAfter(parts: Part[], change: Change): Part[] {
  switch (change.does) {
    case "reword":
      return parts.map((one) => (one.id === change.part ? { id: one.id, text: change.to } : one));
    case "add":
      return parts.toSpliced(change.place, 0, { id: change.part, text: change.text });
    case "remove":
      return parts.filter(({ id }) => id !== change.part);
    // Those without a pair are all kept.
    case "merge":
      return [...parts, ...movedBy(change)];
    case "unmerge": {
      const moved = movedBy(change);
      return parts.filter(({ id }) => !moved.some((one) => one.id === id));
    }
    case "split":
      return halvesOf(change).kept;
    case "unsplit":
      return change.parts;
    // Neither what it needs nor its pages are among what can be edited here, and a deleted one keeps all it has.
    case "rename":
    case "link":
    case "unlink":
    case "unmatch":
    case "rematch":
    case "delete":
    case "bring_back":
      return parts;
  }
}

/** The "Can ..." sentence after a change. Once a split has made it from the Parts, it follows them. */
function canAfter(can: string, before: Part[], change: Change, after: Part[]) {
  if (change.does === "unsplit") return change.can;
  return change.does === "split" || can === canFrom(before) ? canFrom(after) : can;
}

/** A "Can ..." sentence made from the Parts of a Concept. */
export function canFrom(parts: Part[]) {
  const these = parts.length === 1 ? "this" : "each of these";
  return `Can show an understanding of ${these}: ${parts.map(({ text }) => text).join("; ")}.`;
}

/** The Parts that stay in a split, and those that go to the new Concept. */
export function halvesOf({ parts, moved }: Pick<Split, "parts" | "moved">) {
  return { kept: parts.filter(({ id }) => !moved.includes(id)), moving: parts.filter(({ id }) => moved.includes(id)) };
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
    case "split":
      return { ...change, does: "unsplit", dropped };
    case "unsplit":
      return { ...change, does: "split", dropped };
    case "unmatch":
      return { ...change, does: "rematch", dropped };
    case "rematch":
      return { ...change, does: "unmatch", dropped };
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

/**
 * An entry of a log. Answers are logged on the Concept that their Part was made with, also after a merge or
 * a split has given that to another.
 */
export type Logs = { _id: string; concept: Id<"concepts">; at: number } & (
  | ({ type: "result" } & Logged)
  | ({ type: "correction" } & Correction)
  | { type: "withdrawal"; result: string }
  | { type: "ending" }
  | { type: "edit"; change: Change }
  | { type: "undo"; edit: string }
);

/** What counts for a Concept: the Parts that it had when its log began, and what came after. */
export type Counting = { parts: PartId[]; log: Dated[] };

/**
 * What a Concept with these Parts goes by. An edit that was undone is as if it had never been. So a
 * Part that is back has what it had, and what was answered on one that was only added by mistake
 * counts for nothing. The log has the entries of the Concepts merged into it too, and of the one that it was
 * split off, oldest first.
 */
export function countingOf(concept: Id<"concepts">, partsNow: Editable["parts"], log: Logs[]): Counting {
  const withdrawn = new Set(log.flatMap((entry) => (entry.type === "withdrawal" ? [entry.result] : [])));
  const left = withoutUndone(log).filter(({ _id }) => !withdrawn.has(_id));
  const { parts, log: counted } = count(concept, partsNow, left);
  return { parts, log: counted };
}

type Counted = Counting & {
  // The answers and corrections that its estimate goes by, by their places in the log.
  said: Map<number, Logged | Correction>;
  // The Parts whose answers count for it, also those that the Learner has removed.
  own: Set<PartId>;
  // What a Part that came by a merge is called now.
  nameOf: (part: PartId) => PartId;
  // The place that it goes on from.
  from: number;
};

function count(concept: Id<"concepts">, partsNow: Editable["parts"], left: Logs[]): Counted {
  const start = startOfCount(concept, partsNow, left);
  const { parts, log, own, from } = start;
  let { said, nameOf } = start;
  for (const [place, entry] of left.entries()) {
    if (place < from) continue;
    if (entry.type === "result" || entry.type === "correction") {
      const now = onlyOn((id) => own.has(id), inParts(entry, nameOf));
      if (!now) continue;
      log.push({ ...now, at: entry.at });
      said.set(place, now);
    }
    if (entry.type !== "edit" || entry.concept !== concept) continue;
    const { change, at } = entry;
    if (change.does === "split") {
      log.push({ splits: change.moved, half: "kept", at });
      for (const id of change.moved) own.delete(id);
    } else if (change.does === "merge") {
      const other = count(change.other, change.parts, left.slice(0, place));
      const before = nameOf;
      nameOf = (part) => partAfter(change.pairs, other.nameOf(before(part)));
      // Two halves of one Concept have the same answers from before the split, which count once.
      const both = [...said, ...other.said].toSorted(([a], [b]) => a - b);
      said = new Map(both.map(([place, entry]) => [place, inParts(entry, (part) => partAfter(change.pairs, part))]));
      const moved = movedBy(change).map(({ id }) => id);
      for (const id of moved) own.add(id);
      log.push({ at, joins: { parts: other.parts, log: other.log }, pairs: change.pairs, moved, said: [...said.values()] });
    } else {
      log.push({ ...change, at });
      if (change.does === "add") own.add(change.part);
    }
  }
  return { parts, log, said, own, nameOf, from };
}

/** Where the count begins: with nothing, or for one that was split off another, with what counted for that until then. */
function startOfCount(concept: Id<"concepts">, partsNow: Editable["parts"], left: Logs[]): Counted {
  const place = left.findIndex((entry) => entry.type === "edit" && entry.change.does === "split" && entry.change.other === concept);
  const split = left[place];
  if (split?.type === "edit" && split.change.does === "split") {
    const { moved, parts } = split.change;
    const whole = count(split.concept, parts, left.slice(0, place));
    const log = [...whole.log, { splits: moved, half: "moved" as const, at: split.at }];
    return { ...whole, log, own: new Set(moved), from: place + 1 };
  }
  const changes = left.flatMap((entry) => (entry.concept === concept && entry.type === "edit" ? [entry.change] : []));
  const parts = before({ name: "", can: "", parts: partsNow }, changes).parts.map(({ id }) => id);
  return { parts, log: [], said: new Map(), own: new Set(parts), nameOf: (part) => part, from: 0 };
}

/** An answer or a correction as far as it is on certain Parts, if it is. */
export function onlyOn<Entry extends Logged | Correction>(isOwn: (part: PartId) => boolean, entry: Entry): Entry | undefined {
  if (!("says" in entry)) return isOwn(entry.part) ? entry : undefined;
  const parts = entry.parts.filter(isOwn);
  return parts.length > 0 ? { ...entry, parts } : undefined;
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
