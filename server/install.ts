import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fieldsOf } from "../convex/checks.ts";
import type { Install, ListedFile } from "./backup.ts";
import { ADMIN_KEY, convex, CONVEX_URL, fromHere, REPLACED, SET_ASIDE } from "./convex.ts";
import { loadBackup } from "./loadBackup.ts";
import type { Openable } from "./opening.ts";

// For one book, also from a slow disk.
const DOWNLOAD_TIME = 10 * 60_000;
const FILES_AT_ONCE = 200;

/** This install, as server/backup.ts copies it. It needs none of the app's functions, so it works with those of any version. */
export const thisInstall: Install = {
  // From compose.yaml.
  convex: Number(process.env.CONVEX_NUMBER ?? 1),

  async look() {
    const version = await ask(`return await ctx.db.query("version").first();`);
    if (version) {
      const { data, conversion } = fieldsOf(version);
      if (typeof data !== "number") throw new Error("The data doesn't say its version.");
      return { data, needs: conversion ? Number(fieldsOf(conversion).to) : data };
    }
    // Data from before the app kept that. Without any tables, this prints a sentence.
    const tables = (await convex(["data"])).split("\n").filter((line) => /^\w+$/.test(line));
    const hasRecords = await ask(`
      for (const table of ${JSON.stringify(tables)}) if (await ctx.db.query(table).first()) return true;
      return false;`);
    return hasRecords ? { data: 1, needs: 1 } : null;
  },

  // Without the stored files. What the environment holds, which is all the keys, is never in it.
  async exportTables(to) {
    await convex(["export", "--path", to]);
  },

  async listFiles() {
    const files: ListedFile[] = [];
    let cursor: string | null = null;
    for (;;) {
      const answer = await ask(`
        const { page, isDone, continueCursor } = await ctx.db.system
          .query("_storage")
          .paginate({ cursor: ${JSON.stringify(cursor)}, numItems: ${FILES_AT_ONCE} });
        const files = await Promise.all(page.map(async ({ _id, _creationTime, sha256, size, contentType }) =>
          ({ _id, _creationTime, sha256, size, contentType, url: await ctx.storage.getUrl(_id) })));
        return { files, isDone, cursor: continueCursor };`);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the lines above.
      const found = answer as { files: ListedFile[]; cursor: string; isDone: boolean };
      files.push(...found.files);
      if (found.isDone) return files;
      ({ cursor } = found);
    }
  },

  async download({ _id, url }) {
    const answer = await fetch(fromHere(url), { signal: AbortSignal.timeout(DOWNLOAD_TIME) });
    if (!answer.ok || !answer.body) throw new Error(`Convex didn't give the file ${_id}: ${answer.status}`);
    return answer.body;
  },

  async setFailedAt(failedAt) {
    await convex(["run", "backups:setFailedAt", JSON.stringify({ failedAt })]);
  },
};

const contentOf = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");

/** This install, as server/opening.ts opens it. The variables are for its functions. */
export const openable = (variables: Record<string, string>): Openable => ({
  ...thisInstall,

  async whenUp() {
    await until("Convex", async () => fs.existsSync(ADMIN_KEY) && (await answers(`${CONVEX_URL}/version`)));
  },

  setAside() {
    const name = contentOf(SET_ASIDE);
    return name && name !== contentOf(REPLACED) ? path.basename(name.trim()) : null;
  },

  replaceSetAside() {
    fs.writeFileSync(REPLACED, contentOf(SET_ASIDE));
  },

  async load({ tableCheck }) {
    // Before the functions, because loading them reads it.
    await convex(["env", "set", "--force"], variables);
    const folder = tableCheck ? undefined : withoutTableCheck();
    const quietly = ["--yes", "--typecheck=disable", "--codegen=disable", "--skip-large-indexes-check"];
    await convex(["deploy", ...quietly], {}, folder);
    console.log(`[start] functions loaded${tableCheck ? "" : ", without the table check"}`);
  },

  async halt() {
    await convex(["run", "carryOn:halt"]);
  },

  async convert() {
    await convex(["run", "convert:run"]);
  },

  async carryOn() {
    await convex(["run", "carryOn:start"]);
    await convex(["run", "learnerModel:rebuild"]);
  },

  async lookAtKeys() {
    await convex(["run", "openRouterKey:lookAnew"]);
  },

  replaceWith: loadBackup,
});

/** Makes the folder that Convex loads the app from while its records may not fit schema.ts. The app's own can't be written to. */
function withoutTableCheck() {
  const folder = "/tmp/without-table-check";
  fs.rmSync(folder, { recursive: true, force: true });
  // The sample too, because convex/testRequest.ts reads from it.
  for (const name of ["convex", "sample", "convex.json", "package.json", "tsconfig.json"]) {
    fs.cpSync(name, path.join(folder, name), { recursive: true });
  }
  fs.symlinkSync(path.resolve("node_modules"), path.join(folder, "node_modules"));
  fs.writeFileSync(path.join(folder, "convex/tableCheck.ts"), "export const tableCheck: boolean = false;\n");
  return folder;
}

/** Runs a few lines as a query. */
async function ask(lines: string): Promise<unknown> {
  // It prints nothing for null.
  return JSON.parse((await convex(["run", "--inline-query", lines])) || "null");
}

export async function until(name: string, isReady: () => Promise<boolean>) {
  const giveUp = Date.now() + 5 * 60_000;
  while (!(await isReady())) {
    if (Date.now() > giveUp) throw new Error(`${name} didn't answer within five minutes.`);
    await sleep(200);
  }
}

export async function answers(url: string) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}
