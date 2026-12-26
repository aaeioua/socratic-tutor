import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { filesOf, pathOf } from "./backup.ts";
import { convex } from "./convex.ts";

// In Node 26, which the container runs, but not yet in the types.
declare module "node:zlib" {
  class ZipEntry {
    static createStream(name: string, source: AsyncIterable<Uint8Array>, options: { method: "store" }): ZipEntry;
  }
  // oxlint-disable-next-line no-unused-vars -- Adds to the module's own.
  class ZipFile {
    static open(file: string, options: { writable: true }): Promise<ZipFile>;
    addEntry(entry: ZipEntry): Promise<ZipEntry>;
    close(): Promise<void>;
  }
}

/**
 * Replaces everything in the install with a copy from the backups folder, which stays as it
 * is. The functions must be loaded already, without the table check if the copy is older.
 * Nothing backs up what was there before.
 */
export async function loadBackup(folder: string, copy: string) {
  const temporary = fs.mkdtempSync("/tmp/load-backup-");
  try {
    // Convex takes the tables and the files as one zip.
    const whole = path.join(temporary, "whole.zip");
    fs.copyFileSync(path.join(folder, copy, "data.zip"), whole);
    const files = await filesOf(folder, copy);
    const zip = await zlib.ZipFile.open(whole, { writable: true });
    const add = (name: string, source: AsyncIterable<Uint8Array>) =>
      zip.addEntry(zlib.ZipEntry.createStream(`_storage/${name}`, source, { method: "store" }));
    try {
      await add("documents.jsonl", lines(files));
      for (const file of files) await add(file._id, fs.createReadStream(pathOf(folder, file)));
    } finally {
      await zip.close();
    }
    await convex(["import", "--replace-all", "--yes", whole]);
  } finally {
    fs.rmSync(temporary, { recursive: true });
  }
}

async function* lines(records: object[]) {
  for (const record of records) yield Buffer.from(`${JSON.stringify(record)}\n`);
}
