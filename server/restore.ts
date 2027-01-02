// What a Backup goes through before the open app restores it: it is checked whole, and one that the
// Learner sends is first unpacked into a place of its own in the backups folder:
//
//   upload-<number>.partial/2026-12-26T07-15-00Z/...  laid out like the folder itself
//   upload-<number>.partial/files/...
//
// It is moved into the folder only when it is restored, and otherwise removed.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isRecord } from "../convex/checks.ts";
import { copiesIn, COPY, filesOf, hasCode, neededBy, PARTIAL, PARTS, pathOf, STORED, timeOf } from "./backup.ts";
import type { StoredFile, Versions } from "./backup.ts";
import { entriesIn } from "./zip.ts";

// For the Learner to read the question and answer it.
const KEPT_FOR = 60 * 60_000;

const UPLOAD = /^upload-[\da-f-]{36}\.partial$/;

// In every copy of the tables that Convex makes: the list of them.
const TABLES = "_tables/documents.jsonl";

/** Why a Backup can't be restored, in words for the Learner. */
export class Refusal extends Error {}

const NO_BACKUP = "This file isn't a backup from this app, or a part of it didn't arrive. Nothing has changed.";
const DAMAGED = "This backup is damaged, or a part of it is missing, so it can't be restored. Nothing has changed.";
const DISK_FULL = "The disk is full, so the file can't be unpacked. Nothing has changed.";

/** Reads all of a Backup, and refuses it if this version of the app can't restore it. */
export async function checkBackup(folder: string, copy: string, has: Versions) {
  if (!(await copiesIn(folder)).includes(copy)) throw new Refusal("This backup isn't in the folder any more. Nothing has changed.");
  await orRefuse(DAMAGED, async () => {
    const needs = await neededBy(folder, copy);
    if (!Object.values(needs).every(Number.isInteger)) throw new Error(`${copy} doesn't say which version it needs.`);
    // First, because a newer version may keep the rest in another way.
    if (needs.version > has.version) {
      throw new Refusal(
        `This backup needs a newer version of the app: it has data version ${needs.version}, and this one can open data version ${has.version}. Update the app first. Nothing has changed.`,
      );
    }
    if (needs.convex > has.convex) {
      throw new Refusal(
        "This backup was made with a newer version of Convex, the app's database, than this version of the app has. Update the app first. Nothing has changed.",
      );
    }
    const listed: unknown = await filesOf(folder, copy);
    const files: unknown[] = Array.isArray(listed) ? listed : [undefined];
    if (!files.every(isStoredFile)) throw new Error(`The list of files in ${copy} is damaged.`);
    const unique = new Map(files.map((file) => [pathOf(folder, file), file]));
    for (const [saved, { size, sha256 }] of unique) {
      // Without reading it, if it is clear already.
      if ((await fs.stat(saved)).size !== size || (await hashOf(saved)) !== sha256) throw new Error(`${saved} isn't what it was.`);
    }
    const tables = await entriesIn(path.join(folder, copy, "data.zip"));
    if (!tables.some(({ name }) => name === TABLES)) throw new Error(`${copy} has no tables.`);
    for (const table of tables) for await (const _chunk of table.read());
  });
}

/** The file's name in Convex goes into a zip as a name too. */
const isStoredFile = (file: unknown): file is StoredFile =>
  isRecord(file) && typeof file._id === "string" && /^\w+$/.test(file._id) && typeof file.sha256 === "string" && typeof file.size === "number";

async function hashOf(file: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("base64");
}

/** Gives the reason for whatever goes wrong, unless that has its own. */
async function orRefuse<Result>(reason: string, task: () => Promise<Result>) {
  try {
    return await task();
  } catch (error) {
    if (error instanceof Refusal) throw error;
    console.error("[restore] refused:", error);
    throw new Refusal(hasCode(error, "ENOSPC") ? DISK_FULL : reason);
  }
}

/** A Backup that was sent and checked. `folder` is its own place, laid out like the backups folder. */
type Uploaded = { id: string; copy: string; folder: string };

/** Keeps the last Backup that the Learner sent until it is restored or given up, or for an hour. */
export function keepUploads(folder: string, has: Versions) {
  let kept: (Uploaded & { ending: NodeJS.Timeout }) | undefined;

  /** Hands it over, if it is still there. Whoever takes it removes its folder. */
  function takeOut(id: string): Uploaded | undefined {
    if (kept?.id !== id) return undefined;
    const { ending, ...uploaded } = kept;
    clearTimeout(ending);
    kept = undefined;
    return uploaded;
  }

  async function discard(id: string) {
    const uploaded = takeOut(id);
    if (uploaded) await remove(uploaded.folder);
  }

  return {
    takeOut,
    discard,

    /** Saves and checks what is sent. Fails with a Refusal if it is no use, and leaves nothing of it. */
    async take(sent: Readable) {
      const id = randomUUID();
      const own = path.join(folder, `upload-${id}${PARTIAL}`);
      try {
        await fs.mkdir(own);
        const zip = path.join(own, "sent.zip");
        await pipeline(sent, createWriteStream(zip));
        const copy = await unpack(zip, own);
        await fs.rm(zip);
        await checkBackup(own, copy, has);
        const previous = kept && takeOut(kept.id);
        const ending = setTimeout(() => void discard(id).catch((error: unknown) => console.error("[restore] not removed:", error)), KEPT_FOR);
        ending.unref();
        kept = { id, copy, folder: own, ending };
        if (previous) await remove(previous.folder);
        return { id, time: timeOf(copy) };
      } catch (error) {
        await remove(own);
        throw error;
      }
    },
  };
}

const remove = (uploaded: string) => fs.rm(uploaded, { recursive: true, force: true });

/** Unpacks what belongs to a Backup, under names that are known, and nothing else. Returns the name of the Backup. */
async function unpack(zip: string, to: string) {
  const entries = await orRefuse(NO_BACKUP, () => entriesIn(zip));
  const parts = entries.flatMap((entry) => {
    const [inside = "", name = "", ...more] = entry.name.split("/");
    if (more.length > 0) return [];
    const isPart = COPY.test(inside) && PARTS.includes(name);
    return isPart || (inside === "files" && STORED.test(name)) ? [{ inside, name, entry }] : [];
  });
  const [copy, ...others] = new Set(parts.map(({ inside }) => inside).filter((inside) => inside !== "files"));
  if (copy === undefined || others.length > 0) throw new Refusal(NO_BACKUP);
  if (!["data.zip", "files.json"].every((part) => parts.some(({ name }) => name === part))) throw new Refusal(DAMAGED);
  await orRefuse(DAMAGED, async () => {
    for (const inside of [copy, "files"]) await fs.mkdir(path.join(to, inside));
    for (const { inside, name, entry } of parts) {
      await pipeline(entry.read(), createWriteStream(path.join(to, inside, name), { flags: "wx", flush: true }));
    }
  });
  return copy;
}

/** Moves a Backup that was sent and checked into the backups folder, in place of one with the same name. */
export async function moveIn(from: string, folder: string, copy: string) {
  await fs.mkdir(path.join(folder, "files"), { recursive: true });
  // Only those, because nobody has looked at any others.
  const files = await filesOf(from, copy);
  for (const saved of new Set(files.map((file) => pathOf(from, file)))) {
    await fs.rename(saved, path.join(folder, path.relative(from, saved)));
  }
  const target = path.join(folder, copy);
  // It was downloaded here, so there is nothing to replace.
  const isThere = async (part: string) => (await hashOf(path.join(from, copy, part))) === (await hashOf(path.join(target, part)).catch(() => undefined));
  const needs = JSON.stringify(await neededBy(from, copy));
  if ((await isThere("data.zip")) && (await isThere("files.json")) && needs === JSON.stringify(await neededBy(folder, copy))) return;
  const old = `${target}${PARTIAL}`;
  await fs.rm(old, { recursive: true, force: true });
  await fs.rename(target, old).catch((error: unknown) => {
    if (!hasCode(error, "ENOENT")) throw error;
  });
  await fs.rename(path.join(from, copy), target);
  await fs.rm(old, { recursive: true, force: true });
}

/** Removes what was sent to an app that was stopped before it was used. */
export async function clearUploads(folder: string) {
  for (const name of await fs.readdir(folder)) {
    if (UPLOAD.test(name)) await fs.rm(path.join(folder, name), { recursive: true });
  }
}
