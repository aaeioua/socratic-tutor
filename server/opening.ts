// Gets the data ready for this version of the app: converts what is older, and finds out
// what it must not open. A Backup comes before anything that changes the data, and every
// step can be done again, so whatever stops this, the next start goes on from there.
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { canOpen, copiesIn, makeBackup, neededBy } from "./backup.ts";
import type { Install, Versions } from "./backup.ts";
import { moveIn } from "./restore.ts";
import type { Problem } from "./status.ts";

const TRIES = 3;

export type Openable = Install & {
  /** Waits until Convex answers. */
  whenUp(): Promise<void>;
  /** The name of the data that was set aside because it is from a newer Convex, until a Backup has taken its place. Known once Convex answers. */
  setAside(): string | null;
  /** Says that one has. Until then, the newer Convex gets that data back. */
  replaceSetAside(): void;
  /** Loads this version's functions and tables. */
  load(options: { tableCheck: boolean }): Promise<void>;
  /** Calls off everything that is still to run in Convex. */
  halt(): Promise<void>;
  /** Converts what is still to be converted, and gives new data its version. */
  convert(): Promise<void>;
  /** Has the unfinished work go on. */
  carryOn(): Promise<void>;
  /** Notes anew what the keys of this install can do. What a Backup says is of those it was made with. */
  lookAtKeys(): Promise<void>;
  /** Replaces everything with a copy from the backups folder. */
  replaceWith(folder: string, copy: string): Promise<void>;
};

export type Place = {
  /** The backups folder. */
  folder: string;
  /**
   * A file that is there once this install has had data, kept apart from the data. While an
   * update isn't finished, it has the name of the Backup from before it, and while a restore
   * isn't, the names of the one restored and the one from before.
   */
  hadData: string;
  /** A file with the number of the Convex that the app last opened with. */
  openedWith: string;
  /** What this app can open. */
  has: Versions;
  wait?: (time: number) => Promise<unknown>;
};

/** Gets the data ready, or returns why it can't be opened. */
export async function openData(install: Openable, place: Place): Promise<Problem | null> {
  const { folder, has } = place;
  const { version } = has;
  await install.whenUp();
  const hadData = noteFor(install, place);
  const broken = brokenOff(hadData);
  // Unless somebody took that Backup away, as the page says, or put an older version in place.
  if (broken && (await copiesIn(folder)).includes(broken.copy) && canOpen(has, await neededBy(folder, broken.copy))) {
    return finish(install, place, broken);
  }
  const found = await withRetries(place, install, () => install.look());
  if (!found) {
    const { copy, newer, any } = await copyFor(place);
    if (install.setAside()) return { kind: "older_convex", copy, newer };
    if (any || fs.existsSync(hadData)) return { kind: "missing", copy, newer };
  } else if (found.needs > version) {
    return { kind: "older", version, needs: found.needs, copy: (await copyFor(place)).copy };
  }

  // An update that didn't finish, even if only the last step is missing.
  const unfinished = updateFrom(hadData);
  const isOlder = found !== null && (found.data < version || unfinished !== undefined);
  let copy = unfinished ?? (isOlder ? (await copyFor({ folder, has: { ...has, version: found.data } })).copy : undefined);
  // Once an update has begun, the Backup from before it is the one to keep.
  if (isOlder && !unfinished && found.needs === found.data) {
    try {
      copy = await withRetries(place, install, () => makeBackup(folder, install));
    } catch (error) {
      return { kind: "not_backed_up", version, details: messageOf(error) };
    }
    fs.writeFileSync(hadData, copy);
  }
  try {
    await withRetries(place, install, () => getReady(install, place, isOlder));
    return null;
  } catch (error) {
    // One from before there was a number counts as the lowest.
    const convexBefore = Number(noted(place.openedWith) || 1);
    const isConvexNewer = found !== null && convexBefore < has.convex;
    if (!isOlder && !isConvexNewer) throw error;
    // Somebody may have deleted it since.
    const isThere = copy !== undefined && (await copiesIn(folder)).includes(copy);
    // That Backup is already from the newer Convex, so going back needs an earlier one.
    const older = isConvexNewer ? { copy: (await copyFor({ folder, has: { version: found.data, convex: convexBefore } })).copy } : undefined;
    return { kind: "update_failed", version, copy: isThere ? copy : undefined, forOlderConvex: older, details: messageOf(error) };
  }
}

/** Replaces everything with a Backup and gets that ready, or returns why it couldn't. For an app that isn't open. */
export async function restoreData(install: Openable, place: Place, copy: string): Promise<Problem | null> {
  const { folder, has } = place;
  const hadData = noteFor(install, place);
  // What is there now came out of a Backup, or is in one already.
  const broken = brokenOff(hadData);
  if (broken) return finish(install, place, { copy, before: broken.before });
  try {
    const needs = await neededBy(folder, copy);
    if (!canOpen(has, needs)) {
      throw new Error(`This backup needs data version ${needs.version} and Convex ${needs.convex}, and this app has data version ${has.version} with Convex ${has.convex}.`);
    }
    // Before Convex has any tables, or a restore that is cut short would look like a new install.
    fs.writeFileSync(hadData, copy);
    await withRetries(place, install, async () => {
      await install.load({ tableCheck: false });
      await install.halt();
    });
    const before = (await install.look()) ? await withRetries(place, install, () => makeBackup(folder, install, copy)) : undefined;
    return await finish(install, place, { copy, before });
  } catch (error) {
    return { kind: "restore_failed", copy, before: undefined, details: messageOf(error) };
  }
}

/** Why the app goes on with what it had. `isBackedUp` if it was something else than the Backup of that. */
export type NotReplaced = { kind: "not_replaced"; copy: string; isBackedUp: boolean; details: string };

/**
 * Does what `restoreData` does in an app that was open until now, whose functions are still loaded. The Backup has been
 * checked. Until what is there now is backed up, nothing changes, and the app can open again as it was. `from` is where
 * the Backup is, if that isn't yet the backups folder.
 */
export async function replaceData(install: Openable, place: Place, copy: string, from?: string): Promise<Problem | NotReplaced | null> {
  const { folder } = place;
  let before: string | undefined;
  try {
    // It may have been removed since it was checked.
    if (!(await copiesIn(from ?? folder)).includes(copy)) throw new Gone(`There is no backup ${copy}.`);
    await withRetries(place, install, () => install.halt());
    before = await withRetries(place, install, () => makeBackup(folder, install, copy));
    if (from !== undefined) await moveIn(from, folder, copy);
  } catch (error) {
    await withRetries(place, install, () => install.carryOn());
    return { kind: "not_replaced", copy, isBackedUp: before !== undefined || error instanceof Gone, details: messageOf(error) };
  }
  return finish(install, place, { copy, before });
}

class Gone extends Error {}

/** A restore that has begun to replace what is there. `before` is the Backup of that, if there was anything. */
type Restore = { copy: string; before: string | undefined };

/**
 * Puts the Backup in place. From here on the next start does this again if it is cut short, because nobody can tell
 * what is there by then: Convex may go on with it alone.
 */
async function finish(install: Openable, place: Place, { copy, before }: Restore): Promise<Problem | null> {
  try {
    fs.writeFileSync(noteFor(install, place), [RESTORING, copy, ...(before ? [before] : [])].join(" "));
    await withRetries(place, install, async () => {
      await install.load({ tableCheck: false });
      await install.halt();
    });
    await withRetries(place, install, () => install.replaceWith(place.folder, copy));
    console.log(`[start] restored ${copy}`);
    await withRetries(place, install, () => getReady(install, place, true));
  } catch (error) {
    return { kind: "restore_failed", copy, before, details: messageOf(error) };
  }
  // The Backup is in place, whatever comes of this.
  await install.lookAtKeys().catch((error: unknown) => console.error("[start] couldn't look at the keys:", error));
  return null;
}

async function getReady(install: Openable, place: Place, isOlder: boolean) {
  if (isOlder) {
    await install.load({ tableCheck: false });
    // What was still to run knows only one of the two versions.
    await install.halt();
    await install.convert();
    console.log("[start] data converted");
  }
  await install.load({ tableCheck: true });
  await install.convert();
  await install.carryOn();
  const note = noteFor(install, place);
  fs.writeFileSync(place.openedWith, `${place.has.convex}`);
  fs.writeFileSync(place.hadData, "");
  if (install.setAside() === null) return;
  install.replaceSetAside();
  fs.rmSync(note, { force: true });
}

/**
 * The file for `hadData`. While data is set aside, what is in its place has a file of its own: the newer Convex may get
 * its data back, and then goes on with what was noted for that.
 */
function noteFor(install: Openable, { hadData }: Place) {
  const aside = install.setAside();
  return aside === null ? hadData : `${hadData}-${aside}`;
}

const RESTORING = "restoring";

/** The restore that was cut short after it began to replace what was there, if one was. */
function brokenOff(hadData: string): Restore | undefined {
  const [what, copy, before] = noted(hadData).split(" ");
  return what === RESTORING && copy ? { copy, before } : undefined;
}

/** The Backup from before an update or a restore that hasn't finished. */
function updateFrom(hadData: string) {
  const broken = brokenOff(hadData);
  return broken ? (broken.before ?? broken.copy) : noted(hadData) || undefined;
}

const noted = (hadData: string) => (fs.existsSync(hadData) ? fs.readFileSync(hadData, "utf8") : "");

/** The newest copy that this version can open, whether there is a newer one that it can't, and whether there is any. */
async function copyFor({ folder, has }: Pick<Place, "folder" | "has">) {
  const all = await copiesIn(folder);
  for (const [i, copy] of all.entries()) {
    if (canOpen(has, await neededBy(folder, copy))) return { copy, newer: i > 0, any: true };
  }
  return { copy: undefined, newer: all.length > 0, any: all.length > 0 };
}

/** Tries three times, because Convex may restart in the middle of it. */
async function withRetries<Result>({ wait = sleep }: Place, install: Openable, task: () => Promise<Result>) {
  for (let attempt = 1; ; attempt++) {
    await install.whenUp();
    try {
      return await task();
    } catch (error) {
      if (attempt === TRIES) throw error;
      console.log(`[start] failed, trying again: ${messageOf(error)}`);
      await wait(2000);
    }
  }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
