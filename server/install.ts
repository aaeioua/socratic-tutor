import type { Install, ListedFile } from "./backup.ts";
import { convex, fromHere } from "./convex.ts";

// For one book, also from a slow disk.
const DOWNLOAD_TIME = 10 * 60_000;

/** This install, as server/backup.ts copies it. */
export const thisInstall: Install = {
  // Without the stored files. What the environment holds, which is all the keys, is never in it.
  async exportTables(to) {
    await convex(["export", "--path", to]);
  },

  async listFiles() {
    const files: ListedFile[] = [];
    let cursor: string | null = null;
    for (;;) {
      const answer = await convex(["run", "backups:files", JSON.stringify({ cursor })]);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from convex/backups.ts.
      const found = JSON.parse(answer) as { files: ListedFile[]; cursor: string; isDone: boolean };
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
