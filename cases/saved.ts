/** Keeps each result on disk as it arrives, so that a run cut short can carry on. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");

type SavedRun<Result> = {
  // What was tried, so that results of two versions never end up in one run.
  of: string;
  began: string;
  finished: boolean;
  results: Record<string, Result>;
};

/** A name for these files as they are now, and for what else a result depends on. */
export function versionOf(files: string[], ...also: string[]) {
  const hash = createHash("sha256").update(also.join());
  for (const file of files) hash.update(`\n${file}\n`).update(fs.readFileSync(path.join(ROOT, file)));
  return hash.digest("hex").slice(0, 16);
}

/** Opens the last run of the same thing if it isn't finished, else a new one. */
export function openRun<Result>(folder: string, of: string) {
  fs.mkdirSync(folder, { recursive: true });
  const [last] = fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .map((name) => ({ name, run: read<Result>(path.join(folder, name)) }))
    .filter(({ run }) => run.of === of && !run.finished)
    .toSorted((a, b) => b.run.began.localeCompare(a.run.began));

  const began = new Date().toISOString();
  const run: SavedRun<Result> = last?.run ?? { of, began, finished: false, results: {} };
  const file = path.join(folder, last?.name ?? `${began.replaceAll(":", "-")}.json`);
  const write = () => {
    // In one step, so that being cut short can't leave half a file.
    fs.writeFileSync(`${file}.new`, JSON.stringify(run, null, 1));
    fs.renameSync(`${file}.new`, file);
  };

  return {
    file,
    results: run.results as Readonly<Record<string, Result>>,
    save(id: string, result: Result) {
      run.results[id] = result;
      write();
    },
    finish() {
      run.finished = true;
      write();
    },
  };
}

export function read<Result>(file: string) {
  return JSON.parse(fs.readFileSync(file, "utf8")) as SavedRun<Result>;
}
