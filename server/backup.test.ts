// @vitest-environment node
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { keepBackingUp, makeBackup, startBackingUp } from "./backup";
import type { Install, StoredFile } from "./backup";

const DAY = 24 * 60 * 60_000;

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-backups-"));
  vi.useFakeTimers({ now: new Date("2026-12-26T07:15:00Z"), toFake: ["Date"] });
  for (const say of ["log", "error"] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true });
});

/** Stands in for Convex: one text for all the tables, and the stored files by ID. */
function fakeInstall() {
  const files = new Map<string, string>();
  const downloaded: string[] = [];
  const install: Install = {
    convex: 1,
    look: async () => ({ data: 1, needs: 1 }),
    exportTables: async (to) => fs.writeFileSync(to, "all the tables"),
    listFiles: async () => [...files].map(([id, text]) => ({ ...stored(id, text), url: `http://convex/${id}` })),
    download: async ({ _id }) => {
      downloaded.push(_id);
      return new Blob([files.get(_id)!]).stream();
    },
    setFailedAt: async () => undefined,
  };
  return { install, files, downloaded };
}

const digest = (text: string) => createHash("sha256").update(text);

const stored = (_id: string, text: string): StoredFile => ({
  _id,
  _creationTime: 1,
  sha256: digest(text).digest("base64"),
  size: text.length,
  contentType: "application/pdf",
});

const read = (...parts: string[]) => fs.readFileSync(path.join(folder, ...parts), "utf8");
const copies = () => fs.readdirSync(folder).filter((name) => name !== "files").toSorted();
/** What is in the stored files, whatever they are named. */
const keptFiles = () => fs.readdirSync(path.join(folder, "files")).map((name) => read("files", name)).toSorted();

test("a Backup has the time in its name, and holds the tables and the list of files", async () => {
  const { install, files } = fakeInstall();
  files.set("a", "Algebra");

  await makeBackup(folder, install);

  expect(copies()).toEqual(["2026-12-26T07-15-00Z"]);
  expect(read("2026-12-26T07-15-00Z", "data.zip")).toBe("all the tables");
  expect(JSON.parse(read("2026-12-26T07-15-00Z", "files.json"))).toEqual([stored("a", "Algebra")]);
  expect(read("files", digest("Algebra").digest("hex"))).toBe("Algebra");
});

test("a file is stored once, however many copies and records have it", async () => {
  const { install, files, downloaded } = fakeInstall();
  files.set("a", "Algebra").set("same", "Algebra");
  await makeBackup(folder, install);
  vi.setSystemTime(Date.now() + DAY);
  files.set("b", "Topology");
  await makeBackup(folder, install);

  expect(copies()).toHaveLength(2);
  expect(keptFiles()).toEqual(["Algebra", "Topology"]);
  expect(downloaded).toEqual(["a", "b"]);
});

test("a file that is added while the tables are copied is in the Backup too", async () => {
  const { install, files } = fakeInstall();
  const { exportTables } = install;
  install.exportTables = async (to) => {
    files.set("late", "Topology");
    await exportTables(to);
  };

  await makeBackup(folder, install);

  expect(JSON.parse(read(copies()[0]!, "files.json"))).toEqual([stored("late", "Topology")]);
  expect(keptFiles()).toEqual(["Topology"]);
});

test("a stored file that was cut short on the disk is copied again", async () => {
  const { install, files } = fakeInstall();
  files.set("a", "Algebra");
  await makeBackup(folder, install);
  fs.writeFileSync(path.join(folder, "files", digest("Algebra").digest("hex")), "Alg");
  vi.setSystemTime(Date.now() + DAY);

  await makeBackup(folder, install);

  expect(keptFiles()).toEqual(["Algebra"]);
});

test("7 daily and 4 weekly copies are kept, about a month in all", async () => {
  const { install } = fakeInstall();
  for (let day = 0; day < 90; day++) {
    vi.setSystemTime(Date.now() + DAY);
    await makeBackup(folder, install);
  }

  // The last is Friday 26 March. The weekly ones are the last of their weeks, or the last before the daily ones.
  expect(copies().map((name) => name.slice(0, 10))).toEqual([
    "2027-02-28",
    "2027-03-07",
    "2027-03-14",
    "2027-03-19",
    "2027-03-20",
    "2027-03-21",
    "2027-03-22",
    "2027-03-23",
    "2027-03-24",
    "2027-03-25",
    "2027-03-26",
  ]);
});

test("the last copy from before an update stays beside the others, until the next update", async () => {
  const { install } = fakeInstall();
  const days = async (count: number, needs: number) => {
    install.look = async () => ({ data: needs, needs });
    for (let i = 0; i < count; i++) {
      vi.setSystemTime(Date.now() + DAY / 2);
      await makeBackup(folder, install);
    }
    return copies().at(-1)!;
  };
  await days(3, 1);
  const beforeSecond = await days(1, 1);
  // On the same day as the first after it.
  await days(1, 2);
  expect(copies()).toContain(beforeSecond);

  const beforeThird = await days(120, 2);
  expect(copies()).toContain(beforeSecond);
  expect(copies()).toHaveLength(12);

  await days(120, 3);
  expect(copies()).toContain(beforeThird);
  expect(copies()).not.toContain(beforeSecond);
});

test("the last copy from an older Convex stays too, beside the one from just before the update", async () => {
  const { install } = fakeInstall();
  const day = async (needs: number, convex: number) => {
    Object.assign(install, { convex, look: async () => ({ data: needs, needs }) });
    await makeBackup(folder, install);
    vi.setSystemTime(Date.now() + DAY);
    return copies().at(-1)!;
  };
  const older = await day(1, 1);
  // Convex updates itself before the app does.
  const justBefore = await day(1, 2);
  for (let i = 0; i < 60; i++) await day(2, 2);

  expect(copies().slice(0, 2)).toEqual([older, justBefore]);
});

test("under a newer Convex, a Backup is made at once", async () => {
  const { install } = fakeInstall();
  await makeBackup(folder, install);
  vi.setSystemTime(Date.now() + 60_000);

  await startBackingUp(folder, install)();
  expect(copies()).toHaveLength(1);

  const stop = startBackingUp(folder, { ...install, convex: 2 });
  await vi.waitFor(() => expect(copies()).toHaveLength(2));
  await stop();
});

test("what a newer version had stays after going back, also through the next update", async () => {
  const { install } = fakeInstall();
  const backUpAt = async (needs: number) => {
    install.look = async () => ({ data: needs, needs });
    vi.setSystemTime(Date.now() + 60 * 60_000);
    await makeBackup(folder, install);
    return copies().at(-1)!;
  };
  await backUpAt(1);
  const newer = await backUpAt(2);
  const again = await backUpAt(1);

  expect(copies()).toEqual([newer, again]);
});

test("a file goes with the last copy that uses it, and nothing else in the folder does", async () => {
  const { install, files } = fakeInstall();
  fs.writeFileSync(path.join(folder, "notes.txt"), "mine");
  files.set("a", "Algebra").set("b", "Topology");
  await makeBackup(folder, install);
  files.delete("a");
  const seen: number[] = [];
  for (let day = 0; day < 40; day++) {
    vi.setSystemTime(Date.now() + DAY);
    await makeBackup(folder, install);
    seen.push(keptFiles().length);
  }

  // Still there while the first copy was a daily one.
  expect(seen.slice(0, 6)).toEqual([2, 2, 2, 2, 2, 2]);
  expect(keptFiles()).toEqual(["Topology"]);
  expect(read("notes.txt")).toBe("mine");
});

test.each<[string, string[], string, Partial<Install>]>([
  // The whole file is there already for the next try.
  ["the tables", ["Algebra"], "Convex is gone", { exportTables: async (to) => {
    fs.writeFileSync(to, "all the");
    throw new Error("Convex is gone");
  } }],
  ["a file", [], "didn't arrive whole", { download: async () => new Blob(["Alg"]).stream() }],
])("half a copy of %s is never counted as a Backup", async (_what, whole, why, broken) => {
  const { install, files } = fakeInstall();
  files.set("a", "Algebra");

  await expect(makeBackup(folder, { ...install, ...broken })).rejects.toThrow(why);

  expect(copies()).toEqual([]);
  expect(keptFiles()).toEqual(whole);
});

test("what a killed app left half-written is cleared, and not counted", async () => {
  const { install } = fakeInstall();
  fs.mkdirSync(path.join(folder, "2026-12-25T07-15-00Z.partial"));
  fs.mkdirSync(path.join(folder, "files"));
  fs.writeFileSync(path.join(folder, "files", `${digest("Algebra").digest("hex")}.partial`), "Alg");

  await makeBackup(folder, install);

  expect(copies()).toEqual(["2026-12-26T07-15-00Z"]);
  expect(keptFiles()).toEqual([]);
});

/** Runs the daily round for some days, in no time. Returns the hours at which something was tried or reported. */
async function runFor(days: number, install: Install, broken: (at: number) => boolean = () => false) {
  const start = Date.now();
  const events: [hour: number, what: string][] = [];
  const note = (what: string) => events.push([Math.floor((Date.now() - start) / (60 * 60_000)), what]);
  const { exportTables } = install;
  const over = new Error("over");
  const watched: Install = {
    ...install,
    exportTables: async (to) => {
      if (broken(Date.now() - start)) {
        note("broken");
        throw new Error("Convex is gone");
      }
      note("copied");
      await exportTables(to);
    },
    setFailedAt: async (at) => void note(at === null ? "all well" : "failure"),
  };
  const wait = async (time: number) => {
    vi.setSystemTime(Date.now() + time);
    if (Date.now() - start > days * DAY) throw over;
  };
  await expect(keepBackingUp(folder, watched, wait)).rejects.toBe(over);
  return events;
}

test("a Backup is made on the first start, and then every day", async () => {
  const { install } = fakeInstall();

  expect(await runFor(2.5, install)).toEqual([
    [0, "copied"],
    [0, "all well"],
    [24, "copied"],
    [24, "all well"],
    [48, "copied"],
    [48, "all well"],
  ]);
});

test("after a restart, the next one is made a day after the last, or at once if that was longer ago", async () => {
  const { install } = fakeInstall();
  await makeBackup(folder, install);
  vi.setSystemTime(Date.now() + DAY / 4);
  const copied = async () => (await runFor(0.9, install)).filter(([, what]) => what === "copied");

  expect(await copied()).toEqual([[18, "copied"]]);

  vi.setSystemTime(Date.now() + 3 * DAY);
  expect(await copied()).toEqual([[0, "copied"]]);
});

test("a Backup that fails twice is reported, and tried again the next day", async () => {
  const { install } = fakeInstall();

  expect(await runFor(1.5, install, (at) => at < DAY / 2)).toEqual([
    [0, "broken"],
    [0, "broken"],
    [0, "failure"],
    [24, "copied"],
    [24, "all well"],
  ]);
  expect(copies()).toHaveLength(1);
});

test("a Backup that fails once, as while Convex restarts, is made a minute later", async () => {
  const { install } = fakeInstall();

  expect(await runFor(0.5, install, (at) => at === 0)).toEqual([
    [0, "broken"],
    [0, "copied"],
    [0, "all well"],
  ]);
});

test("a report that Convex can't take is sent again, and holds up no Backup", async () => {
  const { install } = fakeInstall();
  const { setFailedAt } = install;
  let sent = 0;
  const started = Date.now();
  install.setFailedAt = async (at) => {
    if (Date.now() - started < 2.5 * DAY) throw new Error("Convex is gone");
    sent++;
    await setFailedAt(at);
  };
  const wait = async (time: number) => {
    vi.setSystemTime(Date.now() + time);
    if (Date.now() - started > 2.7 * DAY) throw new Error("over");
  };

  await expect(keepBackingUp(folder, install, wait)).rejects.toThrow("over");

  expect(copies()).toHaveLength(3);
  expect(sent).toBe(1);
});

test("a folder that can't be read is a failed Backup, and the app goes on", async () => {
  const { install } = fakeInstall();
  fs.chmodSync(folder, 0);

  const events = await runFor(1.5, install);
  fs.chmodSync(folder, 0o700);

  expect(events).toEqual([[0, "failure"], [24, "failure"]]);
});

test("copies from a clock that was ahead stay, and take no place of the others", async () => {
  const { install, files } = fakeInstall();
  files.set("a", "Algebra");
  const now = Date.now();
  for (let day = 0; day < 40; day++) {
    vi.setSystemTime(now + (365 + day) * DAY);
    await makeBackup(folder, install);
  }
  const ahead = copies();
  files.clear();
  vi.setSystemTime(now);

  const copied = (await runFor(9.5, install)).filter(([, what]) => what === "copied");

  expect(copied).toHaveLength(10);
  expect(copies().filter((name) => !ahead.includes(name))).toHaveLength(9);
  expect(copies()).toEqual(expect.arrayContaining(ahead));
  expect(keptFiles()).toEqual(["Algebra"]);
});

test.each(["data.zip", "files.json"])("a copy without its %s doesn't count, and spoils no other", async (missing) => {
  const { install } = fakeInstall();
  await makeBackup(folder, install);
  fs.rmSync(path.join(folder, copies()[0]!, missing));
  vi.setSystemTime(Date.now() + DAY / 4);

  expect((await runFor(0.5, install)).map(([, what]) => what)).toEqual(["copied", "all well"]);
});

test("a copy whose list can't be read leaves every stored file where it is", async () => {
  const { install, files } = fakeInstall();
  files.set("a", "Algebra");
  await makeBackup(folder, install);
  fs.writeFileSync(path.join(folder, copies()[0]!, "files.json"), "[{");
  files.clear();
  vi.setSystemTime(Date.now() + DAY);

  expect((await runFor(0.5, install)).map(([, what]) => what)).toEqual(["copied", "all well"]);
  expect(keptFiles()).toEqual(["Algebra"]);
});

test("told to stop, it finishes the Backup it is making, and makes no more until it is started again", async () => {
  const { install } = fakeInstall();
  const { exportTables } = install;
  let goOn: () => void = () => undefined;
  let tries = 0;
  install.exportTables = async (to) => {
    tries++;
    await new Promise<void>((resolve) => void (goOn = resolve));
    await exportTables(to);
  };
  const stop = startBackingUp(folder, install);
  await expect.poll(() => tries).toBe(1);
  let isStopped = false;
  const stopping = stop().then(() => (isStopped = true));
  await new Promise((resolve) => void setTimeout(resolve, 20));
  expect(isStopped).toBe(false);

  goOn();
  await stopping;
  expect(copies()).toEqual(["2026-12-26T07-15-00Z"]);

  vi.setSystemTime(Date.now() + 2 * DAY);
  await new Promise((resolve) => void setTimeout(resolve, 20));
  expect(tries).toBe(1);
  const stopAgain = startBackingUp(folder, install);
  await expect.poll(() => tries).toBe(2);
  goOn();
  await stopAgain();
  expect(copies()).toHaveLength(2);
});
