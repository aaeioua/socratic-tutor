// @vitest-environment node
// Runs the start-up lines of Convex in compose.yaml on a folder, with something in place of Convex itself.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import type { TestContext } from "vitest";

const LINES = /\n( +)- \|\n((?:\1 {2}.*\n|\n)*)/.exec(fs.readFileSync("compose.yaml", "utf8"))![2]!.replaceAll("$$", "$");

const whole = (text: string) => [text, text, text];
const EMPTY = ["empty", undefined, undefined];

/** A Convex in a folder of its own, so that the tests can run side by side. */
function newConvex({ onTestFinished }: TestContext) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-convex-"));
  for (const inside of ["convex/data", "keys"]) fs.mkdirSync(path.join(folder, inside), { recursive: true });
  const program = (name: string, text: string) => fs.writeFileSync(path.join(folder, "convex", name), `#!/bin/bash\n${text}\n`, { mode: 0o755 });
  program("read_credentials.sh", "mkdir -p data/credentials; echo secret > data/credentials/instance_secret; INSTANCE_NAME=name INSTANCE_SECRET=secret");
  program("generate_key", "echo key");
  // A new one makes its database and folders, and leaves a folder behind that is read-only if it is killed.
  program("run_backend.sh", "mkdir -p data/storage/modules data/storage/files data/tmp; mkdir -p data/tmp/left/in; chmod a-w data/tmp/left; [ -e data/db.sqlite3 ] || echo empty > data/db.sqlite3; echo started");
  const remove = (one: string) => {
    execFileSync("chmod", ["-R", "u+w", one]);
    fs.rmSync(one, { recursive: true });
  };
  onTestFinished(() => remove(folder));

  const at = (...names: string[]) => path.join(folder, ...names);

  /** Starts a Convex with this number, or stops it before its step `stopAt`. Returns whether it got to the end. */
  async function start(number: number, stopAt = Infinity) {
    const stop = stopAt === Infinity ? "" : `steps=0; trap '[ $((steps++)) -lt ${stopAt} ] || kill -9 $$' DEBUG\n`;
    const lines = stop + LINES.replaceAll("/convex", at("convex")).replaceAll("/keys", at("keys"));
    const env = { ...process.env, CONVEX_NUMBER: String(number) };
    const { stdout, stderr, signal } = await new Promise<{ stdout: string; stderr: string; signal: string | null }>((resolve) => {
      execFile("bash", ["-ec", lines], { env }, (error, stdout, stderr) => resolve({ stdout, stderr, signal: error?.signal ?? null }));
    });
    if (signal === null && !stdout.includes("started")) throw new Error(stderr);
    return signal === null;
  }

  /** What the app leaves in Convex: records, a file, and what SQLite hasn't yet moved into its database. */
  function fill(text: string) {
    fs.writeFileSync(at("convex/data/db.sqlite3"), text);
    fs.writeFileSync(at("convex/data/db.sqlite3-wal"), text);
    fs.writeFileSync(at("convex/data/storage/modules/one"), text);
  }

  function dataIn(...inside: string[]) {
    const read = (name: string) => {
      const file = at("convex/data", ...inside, name);
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : undefined;
    };
    return [read("db.sqlite3"), read("db.sqlite3-wal"), read("storage/modules/one")];
  }

  const setAside = () => fs.readdirSync(at("convex/data")).filter((name) => name.startsWith("newer"));
  /** The app restores a Backup in place of what was set aside. */
  function restore(text: string) {
    fill(text);
    fs.mkdirSync(at("keys/from-app"), { recursive: true });
    fs.copyFileSync(at("keys/set-aside"), at("keys/from-app/replaced"));
  }

  /** Whether the app is told. */
  const isTold = () => fs.existsSync(at("keys/set-aside"));

  /** Does this again and again in a copy of the folder as it is now, each time stopped one step later, until it gets to the end. */
  async function stoppedAnywhere(number: number, then: () => Promise<void>) {
    const before = at("before");
    execFileSync("cp", ["-a", at("convex/data"), before]);
    for (let step = 0; ; step++) {
      remove(at("convex/data"));
      execFileSync("cp", ["-a", before, at("convex/data")]);
      const isDone = await start(number, step);
      await then();
      if (isDone) {
        expect(step).toBeGreaterThan(10);
        return;
      }
    }
  }

  return { at, start, fill, restore, dataIn, setAside, isTold, stoppedAnywhere };
}

test.concurrent("data stays where it is under the same Convex and a newer one, also from before there was a number", async (context) => {
  const { at, start, fill, dataIn, setAside, isTold } = newConvex(context);
  await start(1);
  fill("mine");
  fs.rmSync(at("convex/data/number"));

  for (const number of [1, 1, 2, 3, 3]) {
    await start(number);
    expect(dataIn()).toEqual(whole("mine"));
  }

  expect(setAside()).toEqual([]);
  expect(isTold()).toBe(false);
});

test.concurrent("an older Convex starts empty, with the newer data in a dated folder, wherever it was stopped", async (context) => {
  const { at, start, fill, dataIn, setAside, isTold, stoppedAnywhere } = newConvex(context);
  await start(2);
  fill("newer");

  await stoppedAnywhere(1, async () => {
    await start(1);
    expect(dataIn()).toEqual(EMPTY);
    expect(setAside()).toEqual([expect.stringMatching(/^newer-2-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$/)]);
    expect(dataIn(setAside()[0]!)).toEqual(whole("newer"));
    expect(isTold()).toBe(true);
  });
  // The app's key to it stays good.
  expect(fs.existsSync(at("convex/data/credentials/instance_secret"))).toBe(true);
}, 30_000);

test.concurrent("if the newer one is put back while the older one is setting data aside, it has all of it", async (context) => {
  const { start, fill, dataIn, setAside, isTold, stoppedAnywhere } = newConvex(context);
  await start(2);
  fill("newer");

  await stoppedAnywhere(1, async () => {
    await start(2);
    expect(dataIn()).toEqual(whole("newer"));
    expect(setAside()).toEqual([]);
    expect(isTold()).toBe(false);
  });
}, 30_000);

test.concurrent("unless a Backup was restored to the end, the newer Convex gets back what was set aside, wherever it was stopped", async (context) => {
  const { start, fill, dataIn, setAside, isTold, stoppedAnywhere } = newConvex(context);
  await start(2);
  fill("newer");
  await start(1);
  // Half of one.
  fill("half");
  await start(1);
  expect(dataIn()).toEqual(whole("half"));

  await stoppedAnywhere(2, async () => {
    await start(2);
    expect(dataIn()).toEqual(whole("newer"));
    expect(setAside()).toEqual([]);
    expect(isTold()).toBe(false);
  });
}, 30_000);

test.concurrent("and if it is stopped there and the older one starts after all, that data is set aside again", async (context) => {
  const { start, fill, dataIn, setAside, stoppedAnywhere } = newConvex(context);
  await start(2);
  fill("newer");
  await start(1);

  await stoppedAnywhere(2, async () => {
    await start(1);
    expect(dataIn()).toEqual(EMPTY);
    expect(setAside()).toHaveLength(1);
    expect(dataIn(setAside()[0]!)).toEqual(whole("newer"));
  });
}, 30_000);

test.concurrent("what was done meanwhile goes on under the newer Convex, and only the last data set aside is kept", async (context) => {
  const { start, fill, restore, dataIn, setAside, isTold, stoppedAnywhere } = newConvex(context);
  await start(2);
  fill("first");
  await start(1);
  restore("meanwhile");
  await start(1);
  expect(dataIn()).toEqual(whole("meanwhile"));

  await start(2);
  expect(dataIn()).toEqual(whole("meanwhile"));
  expect(isTold()).toBe(false);
  expect(dataIn(setAside()[0]!)).toEqual(whole("first"));

  await stoppedAnywhere(1, async () => {
    await start(1);
    expect(setAside()).toHaveLength(1);
    expect(dataIn(setAside()[0]!)).toEqual(whole("meanwhile"));
  });
}, 30_000);

test.concurrent("going back twice without restoring keeps the data, not the empty Convex in between", async (context) => {
  const { start, fill, dataIn, setAside, isTold } = newConvex(context);
  await start(3);
  fill("newer");
  await start(2);
  await start(1);

  expect(dataIn(setAside()[0]!)).toEqual(whole("newer"));
  expect(isTold()).toBe(true);
  await start(3);
  expect(dataIn()).toEqual(whole("newer"));
});
