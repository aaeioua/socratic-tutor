// Gets the data ready for this version of the app: converts what is older, and finds out
// what it must not open. A Backup comes before anything that changes the data, and every
// step can be done again, so whatever stops this, the next start goes on from there.
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { copiesIn, makeBackup, neededBy } from "./backup.ts";
import type { Install } from "./backup.ts";
import type { Problem } from "./status.ts";

const TRIES = 3;

export type Openable = Install & {
  /** Waits until Convex answers. */
  whenUp(): Promise<void>;
  /** Loads this version's functions and tables. */
  load(options: { tableCheck: boolean }): Promise<void>;
  /** Calls off everything that is still to run in Convex. */
  halt(): Promise<void>;
  /** Converts what is still to be converted, and gives new data its version. */
  convert(): Promise<void>;
  /** Has the unfinished work go on. */
  carryOn(): Promise<void>;
  /** Replaces everything with a copy from the backups folder. */
  replaceWith(folder: string, copy: string): Promise<void>;
};

export type Place = {
  /** The backups folder. */
  folder: string;
  /**
   * A file that is there once this install has had data, kept apart from the data. While an
   * update isn't finished, it has the name of the Backup from before it.
   */
  hadData: string;
  /** The version of the data that this app opens. */
  version: number;
  wait?: (time: number) => Promise<unknown>;
};

/** Gets the data ready, or returns why it can't be opened. */
export async function openData(install: Openable, place: Place): Promise<Problem | null> {
  const { folder, hadData, version } = place;
  const found = await withRetries(place, install, () => install.look());
  if (!found) {
    const { copy, newer, any } = await copyFor(place);
    if (any || fs.existsSync(hadData)) return { kind: "missing", copy, newer };
  } else if (found.needs > version) {
    return { kind: "older", version, needs: found.needs, copy: (await copyFor(place)).copy };
  }

  // An update that didn't finish, even if only the last step is missing.
  const unfinished = updateFrom(hadData);
  const isOlder = found !== null && (found.data < version || unfinished !== undefined);
  let copy = unfinished ?? (isOlder ? (await copyFor({ folder, version: found.data })).copy : undefined);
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
    if (!isOlder) throw error;
    // Somebody may have deleted it since.
    const isThere = copy !== undefined && (await copiesIn(folder)).includes(copy);
    return { kind: "update_failed", version, copy: isThere ? copy : undefined, details: messageOf(error) };
  }
}

/** Replaces everything with a Backup and gets that ready, or returns why it couldn't. */
export async function restoreData(install: Openable, place: Place, copy: string): Promise<Problem | null> {
  const { folder, hadData, version } = place;
  try {
    const needs = await neededBy(folder, copy);
    if (needs > version) throw new Error(`This backup needs version ${needs}, and this is version ${version}.`);
    // Before Convex has any tables, or a restore that is cut short would look like a new install.
    fs.writeFileSync(hadData, copy);
    await withRetries(place, install, async () => {
      await install.load({ tableCheck: false });
      await install.halt();
    });
    if (await install.look()) await withRetries(place, install, () => makeBackup(folder, install, copy));
    await withRetries(place, install, () => install.replaceWith(folder, copy));
    console.log(`[start] restored ${copy}`);
    await withRetries(place, install, () => getReady(install, place, true));
    return null;
  } catch (error) {
    return { kind: "restore_failed", copy, details: messageOf(error) };
  }
}

async function getReady(install: Openable, { hadData }: Place, isOlder: boolean) {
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
  fs.writeFileSync(hadData, "");
}

/** The Backup from before an update that hasn't finished. */
function updateFrom(hadData: string) {
  return fs.existsSync(hadData) ? fs.readFileSync(hadData, "utf8") || undefined : undefined;
}

/** The newest copy that this version can open, whether there is a newer one that it can't, and whether there is any. */
async function copyFor({ folder, version }: Pick<Place, "folder" | "version">) {
  const all = await copiesIn(folder);
  for (const [i, copy] of all.entries()) {
    if ((await neededBy(folder, copy)) <= version) return { copy, newer: i > 0, any: true };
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
