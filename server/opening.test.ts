// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeBackup } from "./backup";
import { openData, restoreData } from "./opening";
import type { Openable } from "./opening";

type Data = { version: number; converting?: true; text: string };

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-opening-"));
  vi.useFakeTimers({ now: new Date("2026-12-26T07:15:00Z"), toFake: ["Date"] });
  for (const say of ["log", "error"] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true });
});

/** Stands in for Convex with one text as all its data, under an app of this version. */
function installAt(version: number, data?: Data) {
  const state = { data, checked: true, halted: false, carriedOn: 0 };
  const install: Openable = {
    whenUp: async () => undefined,
    look: async () => {
      const { data } = state;
      return data ? { data: data.version, needs: data.version + (data.converting ? 1 : 0) } : null;
    },
    load: async ({ tableCheck }) => {
      if (tableCheck && state.data && state.data.version !== version) throw new Error("Schema validation failed.");
      state.checked = tableCheck;
    },
    halt: async () => {
      state.halted = true;
    },
    convert: async () => {
      state.data ??= { version, text: "" };
      if (state.data.version === version) return;
      if (state.checked || !state.halted) throw new Error("The data was converted while something else could run.");
      state.data = { version, text: `${state.data.text}, converted` };
    },
    carryOn: async () => {
      state.carriedOn++;
    },
    replaceWith: async (_folder, copy) => {
      if (state.checked) throw new Error("The table check would refuse this.");
      state.data = JSON.parse(fs.readFileSync(path.join(folder, copy, "data.zip"), "utf8")) as Data;
    },
    exportTables: async (to) => fs.writeFileSync(to, JSON.stringify(state.data)),
    listFiles: async () => [],
    download: async () => new Blob([]).stream(),
    setFailedAt: async () => undefined,
  };
  const place = { folder, hadData: path.join(folder, "had-data"), version, wait: async () => undefined };
  return { install, state, place, open: () => openData(install, place), restore: (copy: string) => restoreData(install, place, copy) };
}

const copies = () => fs.readdirSync(folder).filter((name) => /^\d{4}-/.test(name)).toSorted();
const inCopy = (name: string) => JSON.parse(fs.readFileSync(path.join(folder, name, "data.zip"), "utf8")) as Data;

/** Makes a Backup of this data an hour after the last thing, and returns its name. */
async function backedUp(data: Data) {
  await makeBackup(folder, installAt(data.version, data).install);
  const name = copies().at(-1)!;
  vi.setSystemTime(Date.now() + 60 * 60_000);
  return name;
}

test("a new install opens empty, and so does its next start", async () => {
  const { open, state } = installAt(2);

  expect(await open()).toBeNull();
  expect(await open()).toBeNull();

  expect(state).toMatchObject({ data: { version: 2 }, checked: true, carriedOn: 2 });
  expect(copies()).toEqual([]);
});

test("older data is backed up, converted without the table check, and opened with it", async () => {
  const { open, state } = installAt(3, { version: 1, text: "mine" });

  expect(await open()).toBeNull();

  expect(state).toMatchObject({ data: { version: 3, text: "mine, converted" }, checked: true, carriedOn: 1 });
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "mine" }]);
});

test("a conversion that was stopped goes on without a Backup of what is half done", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { open, state } = installAt(2, { version: 1, converting: true, text: "half" });

  expect(await open()).toBeNull();

  expect(state.data).toEqual({ version: 2, text: "half, converted" });
  expect(copies()).toEqual([before]);
});

test("Convex going away for a moment doesn't stop an update, and it is backed up once", async () => {
  const { install, open, state } = installAt(2, { version: 1, text: "mine" });
  const { convert } = install;
  let tries = 0;
  install.convert = async () => {
    if (++tries === 1) throw new Error("fetch failed");
    await convert();
  };

  expect(await open()).toBeNull();

  expect(state.data).toEqual({ version: 2, text: "mine, converted" });
  expect(copies()).toHaveLength(1);
});

test("an update that breaks says so, with the Backup made before it", async () => {
  const { install, open } = installAt(3, { version: 2, text: "mine" });
  install.convert = async () => {
    throw new Error("This one doesn't fit.");
  };

  const problem = await open();

  expect(problem).toEqual({ kind: "update_failed", version: 3, copy: copies()[0], details: "This one doesn't fit." });
});

test("an update that breaks after all is converted still says so on the next start, with the same Backup", async () => {
  const { install, open, state } = installAt(2, { version: 1, text: "mine" });
  const { load } = install;
  install.load = async (options) => {
    if (options.tableCheck) throw new Error("Schema validation failed.");
    await load(options);
  };
  const first = await open();
  vi.setSystemTime(Date.now() + 60 * 60_000);

  expect(state.data).toMatchObject({ version: 2 });
  expect(await open()).toEqual(first);
  expect(first).toMatchObject({ kind: "update_failed", copy: copies()[0] });

  install.load = load;
  expect(await open()).toBeNull();
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "mine" }]);
});

test("a retry between two conversions keeps to the Backup from before both", async () => {
  const { install, open, state } = installAt(3, { version: 1, text: "mine" });
  install.convert = async () => {
    state.data = { version: 2, text: "between" };
    throw new Error("The second one doesn't fit.");
  };
  await open();
  vi.setSystemTime(Date.now() + 60 * 60_000);

  expect(await open()).toMatchObject({ kind: "update_failed", copy: copies()[0] });
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "mine" }]);
});

test("without a Backup there is no update, and nothing has changed", async () => {
  const { install, open, state } = installAt(2, { version: 1, text: "mine" });
  install.exportTables = async () => {
    throw new Error("The disk is full.");
  };

  expect(await open()).toEqual({ kind: "not_backed_up", version: 2, details: "The disk is full." });
  expect(state).toMatchObject({ data: { version: 1, text: "mine" }, halted: false });
});

test("newer data isn't opened, also if its conversion had only begun, and the last Backup that fits is offered", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  await backedUp({ version: 2, text: "newer" });

  for (const data of [{ version: 2, text: "newer" }, { version: 1, converting: true, text: "half" }] as const) {
    const { open, state } = installAt(1, data);
    expect(await open()).toEqual({ kind: "older", version: 1, needs: 2, copy: before });
    expect(state).toMatchObject({ data, halted: false, carriedOn: 0 });
  }
});

test("missing data is noticed by a Backup or by an earlier start, and the newest Backup is offered", async () => {
  const first = installAt(1);
  await first.open();
  expect(await installAt(1).open()).toEqual({ kind: "missing", copy: undefined, newer: false });

  fs.rmSync(first.place.hadData);
  await backedUp({ version: 1, text: "old" });
  const newest = await backedUp({ version: 1, text: "mine" });
  expect(await installAt(1).open()).toEqual({ kind: "missing", copy: newest, newer: false });

  await backedUp({ version: 2, text: "newer" });
  expect(await installAt(1).open()).toEqual({ kind: "missing", copy: newest, newer: true });
});

test("restoring replaces everything, and backs up what was there first", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { restore, state } = installAt(1, { version: 2, text: "newer" });

  expect(await restore(before)).toBeNull();

  expect(state).toMatchObject({ data: { version: 1, text: "mine" }, checked: true, halted: true, carriedOn: 1 });
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "mine" }, { version: 2, text: "newer" }]);
  // Which the newer version can have back.
  expect(await installAt(2).open()).toMatchObject({ kind: "missing", copy: copies()[1] });
});

test("an older Backup is converted, and one goes into an empty install", async () => {
  const old = await backedUp({ version: 1, text: "mine" });
  const { restore, state } = installAt(3);

  expect(await restore(old)).toBeNull();

  expect(state.data).toEqual({ version: 3, text: "mine, converted" });
  expect(copies()).toEqual([old]);
});

test("a newer Backup is refused, and nothing has changed", async () => {
  const newer = await backedUp({ version: 2, text: "newer" });
  const { restore, state } = installAt(1, { version: 1, text: "mine" });

  expect(await restore(newer)).toMatchObject({ kind: "restore_failed" });
  expect(state.data).toEqual({ version: 1, text: "mine" });
});

test("nothing is replaced that couldn't be backed up", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { install, restore, state } = installAt(1, { version: 2, text: "newer" });
  install.exportTables = async () => {
    throw new Error("The disk is full.");
  };

  expect(await restore(before)).toEqual({ kind: "restore_failed", copy: before, details: "The disk is full." });
  expect(state.data).toEqual({ version: 2, text: "newer" });
});

test("a restore that was cut short doesn't end in an empty app", async () => {
  const copy = await backedUp({ version: 1, text: "mine" });
  const { install, restore, open } = installAt(1);
  install.replaceWith = async () => {
    throw new Error("Convex is gone");
  };
  await restore(copy);
  fs.rmSync(path.join(folder, copy), { recursive: true });

  expect(await open()).toMatchObject({ kind: "missing" });
});
