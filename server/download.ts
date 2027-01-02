// Hands out the Backups that server/backup.ts makes: the list of them, and each as one
// zip. That has the same folders and names as the backups folder, so that unpacking it
// there makes it one of those.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { copiesIn, filesOf, PARTS, pathOf, timeOf } from "./backup.ts";
import { missingBackupPage } from "./status.ts";
import { zipLength, zipOf } from "./zip.ts";
import type { Entry } from "./zip.ts";

/** What the Backups tab shows. The newest copy comes first. */
export type BackupList = {
  /** When the last was made, or null if there is none. */
  last: number | null;
  /** The size is that of its download, or null if a part of it is missing. */
  copies: { name: string; time: number; size: number | null }[];
  /** The last restore, if the app shut for it and then replaced nothing, and why. It is forgotten with the next one or the next start. */
  notRestored: { time: number; isBackedUp: boolean; details: string } | null;
};

export async function sendList(folder: string, notRestored: BackupList["notRestored"], res: http.ServerResponse) {
  const copies: BackupList["copies"] = [];
  for (const name of await copiesIn(folder)) {
    const size = await partsOf(folder, name).then(zipLength, () => null);
    copies.push({ name, time: timeOf(name), size });
  }
  const now = Date.now();
  // Not one that was made while the clock was ahead, unless there is no other.
  const last = (copies.find(({ time }) => time <= now) ?? copies[0])?.time ?? null;
  sendJson(res, 200, { last, copies, notRestored } satisfies BackupList);
}

export function sendJson(res: http.ServerResponse, status: number, content: object) {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  res.writeHead(status, headers).end(JSON.stringify(content));
}

/**
 * Sends a Backup as it reads it. If a part goes missing on the way, the connection
 * breaks off before the length that was announced, so the browser says that it failed.
 */
export async function sendBackup(folder: string, name: string, res: http.ServerResponse) {
  let parts;
  try {
    if (!(await copiesIn(folder)).includes(name)) throw new Error(`There is no Backup ${name}.`);
    parts = await partsOf(folder, name);
  } catch (error) {
    console.error("[backup] can't be downloaded:", error);
    const { headers, body } = missingBackupPage();
    res.writeHead(404, headers).end(body);
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/zip",
    "Content-Length": zipLength(parts),
    "Content-Disposition": `attachment; filename="socratic-tutor-backup-${name}.zip"`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  await pipeline(zipOf(parts), res);
}

/** Everything that a Backup needs, or an error if some of it isn't there. */
async function partsOf(folder: string, copy: string) {
  const parts: Entry[] = [];
  const add = async (file: string, expected?: { size: number; sha256: string }) => {
    const { size } = await fs.stat(file);
    if (expected && size !== expected.size) throw new Error(`${file} isn't whole.`);
    const name = path.relative(folder, file).replaceAll(path.sep, "/");
    parts.push({ name, size, read: () => checkedContentOf(file, size, expected?.sha256) });
  };
  for (const name of await fs.readdir(path.join(folder, copy))) {
    if (PARTS.includes(name)) await add(path.join(folder, copy, name));
  }
  // Two records can have the same file.
  const files = new Map((await filesOf(folder, copy)).map((file) => [pathOf(folder, file), file]));
  for (const [saved, file] of files) await add(saved, file);
  return parts;
}

/** Reads a file, and fails at its end if it wasn't what it should be. */
async function* checkedContentOf(file: string, size: number, sha256?: string) {
  const hash = createHash("sha256");
  let length = 0;
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (sha256) hash.update(chunk);
    yield chunk;
  }
  if (length !== size || (sha256 && hash.digest("base64") !== sha256)) throw new Error(`${file} isn't what it was.`);
}
