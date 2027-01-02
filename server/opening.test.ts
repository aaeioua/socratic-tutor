// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeBackup } from "./backup";
import { openData, replaceData, restoreData } from "./opening";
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
function installAt(version: number, data?: Data, convex = 1) {
  const state = { setAside: null as string | null, data, checked: true, halted: false, carriedOn: 0 };
  const install: Openable = {
    convex,
    setAside: () => state.setAside,
    replaceSetAside: () => {
      state.setAside = null;
    },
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
      state.halted = false;
    },
    lookAtKeys: async () => undefined,
    replaceWith: async (_folder, copy) => {
      if (state.checked) throw new Error("The table check would refuse this.");
      state.data = JSON.parse(fs.readFileSync(path.join(folder, copy, "data.zip"), "utf8")) as Data;
    },
    exportTables: async (to) => fs.writeFileSync(to, JSON.stringify(state.data)),
    listFiles: async () => [],
    download: async () => new Blob([]).stream(),
    setFailedAt: async () => undefined,
  };
  const place = { folder, hadData: path.join(folder, "had-data"), openedWith: path.join(folder, "convex-number"), has: { version, convex }, wait: async () => undefined };
  const replace = (copy: string, from?: string) => replaceData(install, place, copy, from);
  return { install, state, place, replace, open: () => openData(install, place), restore: (copy: string) => restoreData(install, place, copy) };
}

const copies = () => fs.readdirSync(folder).filter((name) => /^\d{4}-/.test(name)).toSorted();
const inCopy = (name: string) => JSON.parse(fs.readFileSync(path.join(folder, name, "data.zip"), "utf8")) as Data;

/** Makes a Backup of this data an hour after the last thing, and returns its name. */
async function backedUp(data: Data, convex = 1) {
  await makeBackup(folder, installAt(data.version, data, convex).install);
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

  expect(problem).toEqual({ kind: "update_failed", version: 3, copy: copies()[0], forOlderConvex: undefined, details: "This one doesn't fit." });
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

test("data that Convex set aside isn't called missing, and the last Backup that the older Convex can open is offered", async () => {
  const daily = await backedUp({ version: 1, text: "mine" });
  await backedUp({ version: 1, text: "since" }, 2);
  const { open, restore, state } = installAt(1);
  state.setAside = "newer-2";

  expect(await open()).toEqual({ kind: "older_convex", copy: daily, newer: true });
  expect(await restore(daily)).toBeNull();
  expect(state.data).toEqual({ version: 1, text: "mine" });
  expect(await open()).toBeNull();
});

test("a restore into an older Convex that breaks off is finished by the next start, and has no part in what the newer one goes on with", async () => {
  const daily = await backedUp({ version: 1, text: "mine" });
  const { install, open, restore, state } = installAt(1);
  state.setAside = "newer-2";
  const { replaceWith } = install;
  install.replaceWith = async () => {
    throw new Error("Convex is gone");
  };
  expect(await restore(daily)).toMatchObject({ kind: "restore_failed" });

  // The newer one is back, with its data.
  const newer = installAt(1, { version: 1, text: "since" }, 2);
  expect(await newer.open()).toBeNull();
  expect(newer.state.data).toEqual({ version: 1, text: "since" });

  expect(state.setAside).toBe("newer-2");
  install.replaceWith = replaceWith;
  expect(await open()).toBeNull();
  expect(state).toMatchObject({ setAside: null, data: { text: "mine" } });
});

test("without any Backup, data that was set aside is still not called missing", async () => {
  const { open, state } = installAt(1);
  state.setAside = "newer-2";

  expect(await open()).toEqual({ kind: "older_convex", copy: undefined, newer: false });
});

test("a Backup from a newer Convex isn't restored, nor one that a newer version was restoring", async () => {
  const daily = await backedUp({ version: 1, text: "mine" });
  const newer = await backedUp({ version: 1, text: "since" }, 2);
  const { open, place, restore, state } = installAt(1);
  state.setAside = "newer-2";
  expect(await restore(newer)).toMatchObject({ kind: "restore_failed" });

  fs.writeFileSync(place.hadData, `restoring ${newer}`);
  expect(await open()).toMatchObject({ kind: "older_convex", copy: daily });
  expect(state.data).toBeUndefined();
});

test("an update that breaks and came with a newer Convex says which Backup going back offers", async () => {
  const daily = await backedUp({ version: 1, text: "mine" });
  const { install, open } = installAt(2, { version: 1, text: "since" }, 2);
  install.convert = async () => {
    throw new Error("This one doesn't fit.");
  };

  expect(await open()).toMatchObject({ kind: "update_failed", copy: copies()[1], forOlderConvex: { copy: daily } });
  // Also if only Convex is newer, or there is no such Backup.
  const same = installAt(1, { version: 1, text: "since" }, 2);
  same.install.load = install.convert;
  fs.rmSync(path.join(folder, "had-data"));
  expect(await same.open()).toMatchObject({ kind: "update_failed", copy: undefined, forOlderConvex: { copy: daily } });
  fs.rmSync(path.join(folder, daily), { recursive: true });
  vi.setSystemTime(Date.now() + 60_000);
  expect(await open()).toMatchObject({ kind: "update_failed", forOlderConvex: { copy: undefined } });
});

test("an update that breaks after the app has opened with the newer Convex offers the Backup made just before it", async () => {
  await backedUp({ version: 1, text: "mine" });
  await installAt(1, { version: 1, text: "since" }, 2).open();
  const { install, open } = installAt(2, { version: 1, text: "since" }, 2);
  install.convert = async () => {
    throw new Error("This one doesn't fit.");
  };

  expect(await open()).toMatchObject({ kind: "update_failed", copy: copies()[1], forOlderConvex: undefined });
});

test("restoring replaces everything, and backs up what was there first", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { restore, state } = installAt(1, { version: 2, text: "newer" });

  expect(await restore(before)).toBeNull();

  expect(state).toMatchObject({ data: { version: 1, text: "mine" }, checked: true, carriedOn: 1 });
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

  expect(await restore(before)).toEqual({ kind: "restore_failed", copy: before, before: undefined, details: "The disk is full." });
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

test("a Backup replaces what is in the open app, which is backed up first, and an older one is converted", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { replace, state } = installAt(2, { version: 2, text: "since" });

  expect(await replace(before)).toBeNull();

  expect(state).toMatchObject({ data: { version: 2, text: "mine, converted" }, checked: true, carriedOn: 1 });
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "mine" }, { version: 2, text: "since" }]);
});

test("one that was sent is moved into the folder, but not before what is there now is backed up", async () => {
  const sent = await backedUp({ version: 1, text: "sent" });
  const from = path.join(folder, "upload");
  fs.mkdirSync(from);
  fs.renameSync(path.join(folder, sent), path.join(from, sent));
  const { install, replace, state } = installAt(1, { version: 1, text: "mine" });
  const { exportTables } = install;
  install.exportTables = async () => {
    throw new Error("The disk is full.");
  };
  await replace(sent, from);
  expect(copies()).toEqual([]);

  install.exportTables = exportTables;
  expect(await replace(sent, from)).toBeNull();

  expect(state.data).toEqual({ version: 1, text: "sent" });
  expect(copies().map(inCopy)).toEqual([{ version: 1, text: "sent" }, { version: 1, text: "mine" }]);
});

test("what couldn't be backed up stays in the open app, and its work goes on", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { install, open, replace, state } = installAt(1, { version: 1, text: "since" });
  install.exportTables = async () => {
    throw new Error("The disk is full.");
  };

  expect(await replace(before)).toEqual({ kind: "not_replaced", copy: before, isBackedUp: false, details: "The disk is full." });
  expect(state).toMatchObject({ data: { version: 1, text: "since" }, checked: true, halted: false, carriedOn: 1 });
  expect(await open()).toBeNull();
});

test("if the Backup is gone by then, the open app stays as it is", async () => {
  const before = await backedUp({ version: 1, text: "mine" });
  const { replace, state } = installAt(1, { version: 1, text: "since" });
  fs.rmSync(path.join(folder, before), { recursive: true });

  expect(await replace(before)).toMatchObject({ kind: "not_replaced", isBackedUp: true });
  expect(state).toMatchObject({ data: { text: "since" }, halted: false });
});

test("what the Learner had stays in the folder for weeks, however many Backups are restored that day", async () => {
  const first = await backedUp({ version: 1, text: "first" });
  const { install, replace } = installAt(1, { version: 1, text: "mine" });
  const inFolder = () => copies().map((name) => inCopy(name).text);

  await replace(first);
  vi.setSystemTime(Date.now() + 60_000);
  await replace(first);
  vi.setSystemTime(Date.now() + 60_000);
  await makeBackup(folder, install);
  expect(inFolder()).toContain("mine");

  for (let week = 0; week < 12; week++) {
    vi.setSystemTime(Date.now() + 7 * 24 * 60 * 60_000);
    await makeBackup(folder, install);
  }
  expect(inFolder()).not.toContain("mine");
});

test("a restore that breaks off is finished by the next start, or what was there before is put back", async () => {
  const wanted = await backedUp({ version: 1, text: "wanted" });
  const { install, open, replace, restore, state } = installAt(2, { version: 2, text: "mine" });
  const { convert, replaceWith } = install;
  const breaks = async () => {
    throw new Error("This one doesn't fit.");
  };
  install.replaceWith = async () => {
    throw new Error("Convex is gone");
  };
  const failed = await replace(wanted);
  const mine = copies().at(-1)!;
  expect(failed).toEqual({ kind: "restore_failed", copy: wanted, before: mine, details: "Convex is gone" });

  // The Backup arrives now, but doesn't convert.
  Object.assign(install, { replaceWith, convert: breaks });
  expect(await open()).toEqual({ kind: "restore_failed", copy: wanted, before: mine, details: "This one doesn't fit." });

  install.convert = convert;
  expect(await open()).toBeNull();
  expect(state.data).toEqual({ version: 2, text: "wanted, converted" });

  // The same again, but the Learner goes back.
  install.convert = breaks;
  vi.setSystemTime(Date.now() + 60_000);
  await replace(wanted);
  install.convert = convert;
  expect(await restore(mine)).toBeNull();
  expect(state.data).toEqual({ version: 2, text: "mine" });
});
