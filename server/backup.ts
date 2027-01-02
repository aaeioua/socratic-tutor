// Copies everything in the install into the backups folder once a day:
//
//   2026-12-26T07-15-00Z/data.zip    Convex's own copy of the tables
//   2026-12-26T07-15-00Z/files.json  the files that were stored then
//   2026-12-26T07-15-00Z/needs.json  the oldest version of the app that can open it
//   2026-12-26T07-15-00Z/convex.json the number in compose.yaml of the Convex it was made with
//   2026-12-26T07-15-00Z/replaced    there only if it was made because another was restored
//   files/<SHA-256>                  each of those files, once for all copies
//
// Whatever is still being written has a name that ends in ".partial". Only a whole copy
// gets its own name, so half of one never counts.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DAILY = 7;
const WEEKLY = 4;

export const PARTIAL = ".partial";
export const COPY = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$/;
export const STORED = /^[\da-f]{64}$/;

/** What a copy's own folder has. One from before there were conversions has no needs.json, and one from before Convex had a number no convex.json. */
export const PARTS = ["data.zip", "files.json", "needs.json", "convex.json"];

// Two restores on one day would otherwise leave only what the first one brought, and not what the Learner had.
const REPLACED = "replaced";
// As long as the last weekly copy.
const REPLACED_KEPT_FOR = (DAILY + WEEKLY * 7) * DAY;

/** A file in Convex, with the names Convex gives its details. */
export type StoredFile = {
  _id: string;
  _creationTime: number;
  // In Base64.
  sha256: string;
  size: number;
  contentType?: string;
};

/** One that is in Convex now, with where to get it. */
export type ListedFile = StoredFile & { url: string };

/**
 * The version of the data, and the oldest version of the app that can open it. That is
 * one more once a conversion has begun.
 */
export type Found = { data: number; needs: number };

/** What a Backup needs, or what an app has: a version of the data, and the number of a Convex. An older Convex may not read what a newer one made. */
export type Versions = { version: number; convex: number };

/** Whether an app that has this can open a Backup that needs that. */
export const canOpen = (has: Versions, needs: Versions) => needs.version <= has.version && needs.convex <= has.convex;

/** What a Backup is made from. */
export type Install = {
  /** The number of its Convex in compose.yaml. */
  convex: number;
  /** Null if there is nothing. */
  look(): Promise<Found | null>;
  exportTables(to: string): Promise<void>;
  listFiles(): Promise<ListedFile[]>;
  download(file: ListedFile): Promise<AsyncIterable<Uint8Array>>;
  /** Tells the Learner when a Backup failed, or with null that none has since. */
  setFailedAt(at: number | null): Promise<void>;
};

/**
 * Makes a Backup now if the last one is more than a day old or from another Convex, and then every day for as
 * long as the app runs, or until `stopping`. It looks at the clock every few minutes,
 * because a timer stands still while the computer sleeps.
 */
export async function keepBackingUp(
  folder: string,
  install: Install,
  wait: (time: number) => Promise<unknown> = sleep,
  stopping?: AbortSignal,
) {
  const now = Date.now();
  // Not one from the future, made while the clock was wrong. A folder that can't be read
  // fails below, where the Learner is told.
  const last = await lastBefore(now).catch(() => undefined);
  let next = last === undefined ? now : last + DAY;
  let failedAt: number | null = null;
  // Also on start, because what failed before may have been made up for.
  let isTold = false;
  while (!stopping?.aborted) {
    // Further off than a day, the clock has been put back since.
    if (Date.now() >= next || next - Date.now() > DAY) {
      next = Date.now() + DAY;
      failedAt = (await succeeds()) ? null : Date.now();
      isTold = false;
    }
    isTold ||= await tell(failedAt);
    await wait(isTold ? 5 * MINUTE : MINUTE);
  }

  async function lastBefore(now: number) {
    for (const copy of await copiesIn(folder)) {
      if (timeOf(copy) <= now && (await neededBy(folder, copy)).convex === install.convex) return timeOf(copy);
    }
    return undefined;
  }

  /** Tries twice, because Convex may just be restarting. */
  async function succeeds() {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) await wait(MINUTE);
      if (stopping?.aborted) break;
      try {
        await makeBackup(folder, install);
        console.log("[backup] made");
        return true;
      } catch (error) {
        console.error("[backup] failed:", error);
      }
    }
    return false;
  }

  async function tell(at: number | null) {
    try {
      await install.setFailedAt(at);
      return true;
    } catch (error) {
      console.error("[backup] couldn't tell the Learner:", error);
      return false;
    }
  }
}

/** Keeps backing up until it is told to stop, which takes until a Backup that is being made is done. */
export function startBackingUp(folder: string, install: Install) {
  const stopping = new AbortController();
  const { signal } = stopping;
  const wait = (time: number) => sleep(time, undefined, { signal }).catch(() => undefined);
  const stopped = keepBackingUp(folder, install, wait, signal);
  return async () => {
    stopping.abort();
    await stopped;
  };
}

/** Where a stored file is in the backups folder. */
export function pathOf(folder: string, { sha256 }: StoredFile) {
  // In hex, because some disks take "a" and "A" for the same name.
  return path.join(folder, "files", Buffer.from(sha256, "base64").toString("hex"));
}

/** Adds a copy, then removes the copies and files that are no longer needed, but not the one that is about to be restored. Returns its name. */
export async function makeBackup(folder: string, install: Install, restoring?: string) {
  await clearPartial(folder);
  await fs.mkdir(path.join(folder, "files"), { recursive: true });
  const name = nameAt(Date.now());
  const copy = path.join(folder, name);
  const partial = `${copy}${PARTIAL}`;
  try {
    await fs.mkdir(partial);
    // Before the tables, so that a file deleted meanwhile is there for the records that have
    // it, and again after them, for the files added meanwhile.
    const before = await saveFiles(folder, install);
    const tables = path.join(partial, "data.zip");
    await install.exportTables(tables);
    await flush(tables);
    const after = await saveFiles(folder, install);
    // Without the address, which is as good as a key to the file.
    const files = new Map([...before, ...after].map(({ url: _url, ...file }) => [file._id, file]));
    await fs.writeFile(path.join(partial, "files.json"), JSON.stringify([...files.values()]), { flush: true });
    const { needs } = (await install.look()) ?? { needs: 1 };
    await fs.writeFile(path.join(partial, "needs.json"), JSON.stringify(needs), { flush: true });
    await fs.writeFile(path.join(partial, "convex.json"), JSON.stringify(install.convex), { flush: true });
    if (restoring !== undefined) await fs.writeFile(path.join(partial, REPLACED), "");
    await fs.rename(partial, copy);
  } catch (error) {
    await clearPartial(folder);
    throw error;
  }
  // The new copy is whole, whatever happens to the old ones.
  await removeOld(folder, restoring).catch((error: unknown) => console.error("[backup] couldn't remove old copies:", error));
  return name;
}

/** Waits until it is on the disk, so that a power cut can't leave a whole name on half a copy. */
async function flush(file: string) {
  const open = await fs.open(file, "r+");
  try {
    await open.sync();
  } finally {
    await open.close();
  }
}

async function saveFiles(folder: string, install: Install) {
  const files = await install.listFiles();
  for (const file of files) {
    const saved = pathOf(folder, file);
    const found = await fs.stat(saved).catch(() => undefined);
    if (found?.size === file.size) continue;

    const partial = `${saved}${PARTIAL}`;
    const hash = createHash("sha256");
    await pipeline(
      await install.download(file),
      async function* hashed(chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(partial, { flush: true }),
    );
    if (hash.digest("base64") !== file.sha256) throw new Error(`The file ${file._id} didn't arrive whole.`);
    await fs.rename(partial, saved);
  }
  return files;
}

async function clearPartial(folder: string) {
  for (const inside of [folder, path.join(folder, "files")]) {
    const names = await fs.readdir(inside).catch(() => []);
    for (const name of names) {
      const whole = name.slice(0, -PARTIAL.length);
      if (name.endsWith(PARTIAL) && (COPY.test(whole) || STORED.test(whole))) {
        await fs.rm(path.join(inside, name), { recursive: true });
      }
    }
  }
}

async function removeOld(folder: string, restoring?: string) {
  const all = await copiesIn(folder);
  // One from the future, made while the clock was wrong, takes no other's place. It stays until its time comes.
  const now = Date.now();
  const ahead = all.filter((name) => timeOf(name) > now);
  const past = all.slice(ahead.length);
  const kept = new Set([...ahead, ...toKeep(past), ...(await forOtherVersions(folder, past)), ...(await replacedIn(folder, past)), restoring]);
  for (const name of all.filter((one) => !kept.has(one))) {
    const old = path.join(folder, name);
    await fs.rename(old, `${old}${PARTIAL}`);
  }
  await clearPartial(folder);

  // If one of the lists can't be read, this ends here, and every stored file stays.
  const used = new Set<string>();
  for (const name of all.filter((one) => kept.has(one))) {
    for (const file of await filesOf(folder, name)) used.add(pathOf(folder, file));
  }
  for (const name of await fs.readdir(path.join(folder, "files"))) {
    const file = path.join(folder, "files", name);
    if (STORED.test(name) && !used.has(file)) await fs.rm(file);
  }
}

/** The files that a copy needs. */
export async function filesOf(folder: string, copy: string) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Written by makeBackup.
  return JSON.parse(await fs.readFile(path.join(folder, copy, "files.json"), "utf8")) as StoredFile[];
}

/** The names of the whole copies, newest first. One that somebody deleted half of isn't. */
export async function copiesIn(folder: string) {
  const whole = [];
  for (const name of (await fs.readdir(folder)).filter((one) => COPY.test(one)).toSorted().toReversed()) {
    const inside = await fs.readdir(path.join(folder, name));
    if (inside.includes("data.zip") && inside.includes("files.json")) whole.push(name);
  }
  return whole;
}

/** What a copy needs. Those from before there was a number for it don't say. */
export async function neededBy(folder: string, copy: string): Promise<Versions> {
  const numberIn = async (file: string) => {
    try {
      return Number(JSON.parse(await fs.readFile(path.join(folder, copy, file), "utf8")));
    } catch (error) {
      if (hasCode(error, "ENOENT")) return 1;
      throw error;
    }
  };
  return { version: await numberIn("needs.json"), convex: await numberIn("convex.json") };
}

/**
 * The last copy that an older version can open, however old it is, because going back needs
 * it, and the last that needs a newer version, which was made when the Learner went back. The
 * same for Convex: the copy from before an update is already from the newer one.
 */
async function forOtherVersions(folder: string, [newest, ...others]: string[]) {
  if (newest === undefined) return [];
  const newestNeeds = await neededBy(folder, newest);
  const needs = await Promise.all(others.map(async (copy) => ({ copy, ...(await neededBy(folder, copy)) })));
  return (["version", "convex"] as const).flatMap((part) => {
    const older = needs.find((one) => one[part] < newestNeeds[part]);
    const newer = needs.find((one) => one[part] > newestNeeds[part]);
    return [older, newer].flatMap((one) => (one ? [one.copy] : []));
  });
}

/** Those of the last weeks that hold what was there before another was restored. */
async function replacedIn(folder: string, names: string[]) {
  const recent = names.filter((name) => Date.now() - timeOf(name) < REPLACED_KEPT_FOR);
  const marked = await Promise.all(recent.map(async (name) => (await fs.readdir(path.join(folder, name))).includes(REPLACED)));
  return recent.filter((_name, i) => marked[i]);
}

/** The newest of each of the last 7 days that have one, and of the 4 weeks before those days. */
function toKeep(newestFirst: string[]) {
  const days = firstOfEach(newestFirst, (name) => Math.floor(timeOf(name) / DAY));
  // 1 January 1970 was a Thursday, and a week starts on Monday.
  const weeks = firstOfEach(days.slice(DAILY), (name) => Math.floor((timeOf(name) / DAY + 3) / 7));
  return [...days.slice(0, DAILY), ...weeks.slice(0, WEEKLY)];
}

function firstOfEach(names: string[], groupOf: (name: string) => number) {
  return names.filter((name, i) => i === 0 || groupOf(name) !== groupOf(names[i - 1] ?? ""));
}

/** Whether it is this error of the system's, such as ENOENT. */
export const hasCode = (error: unknown, code: string) => error instanceof Error && "code" in error && error.code === code;

/** Without colons, which Windows doesn't allow in a name. */
const nameAt = (time: number) => new Date(time).toISOString().replace(/\.\d+/, "").replaceAll(":", "-");

export const timeOf = (name: string) => Date.parse(name.replace(/T(\d\d)-(\d\d)-/, "T$1:$2:"));
