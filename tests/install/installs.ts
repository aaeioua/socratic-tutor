// What the tests with whole installs share.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, vi } from "vitest";
import { composeOn } from "../browser/compose";
import type { App } from "../browser/compose";
import type { Step } from "../fakeModel";

/** Runs a command in one of the containers, and returns what it prints. */
export const run = (app: App, ...command: string[]) =>
  composeOn(app, ["exec", "-T", ...command], ["ignore", "pipe", "inherit"]).trim();

// As server/enter.sh starts the app. Without this it would be root, which under Docker isn't
// the owner of the backups folder.
const AS_THE_APP = `exec setpriv --reuid="$(stat -c %u /backups)" --regid="$(stat -c %g /backups)" --clear-groups \\
  --inh-caps=-all --bounding-set=-all "$@"`;

/** Runs a script in the app's container as the app itself, with its own modules. */
export const script = (app: App, code: string) =>
  run(app, "app", "sh", "-c", AS_THE_APP, "sh", "node", "--input-type=module", "-e", code);

/** Calls one of the app's functions as the Learner. */
export function call(app: App, name: string, args: object) {
  const command = ["run", "--identity", '{"subject":"learner"}', name, JSON.stringify(args)];
  const code = `import { convex } from "./server/convex.ts"; console.log(await convex(${JSON.stringify(command)}));`;
  // It prints nothing for null.
  return JSON.parse(script(app, code) || "null") as unknown;
}

/** Sets a variable of the app's functions, or takes it away. */
export const setVariable = (app: App, name: string, value?: string) =>
  script(app, `import { setVariable } from "./server/convex.ts"; await setVariable(${JSON.stringify(name)}, ${JSON.stringify(value)});`);

/** Until it answers, if only with a status page. Before that, Docker accepts a connection and drops it. */
export async function start(app: App) {
  composeOn(app, ["up", "-d", "--force-recreate"]);
  await vi.waitFor(() => fetch(app.url), { timeout: 30_000, interval: 200 });
}

export const answers = (app: App) =>
  vi.waitFor(async () => expect((await fetch(app.url)).ok).toBe(true), { timeout: 180_000, interval: 500 });

export const copiesOf = (app: App) => fs.readdirSync(app.backups).filter((name) => /^\d{4}-.*Z$/.test(name)).toSorted();

/** The Threads of the app's only Project, the last used first. */
export function threadsOf(app: App) {
  const [project] = call(app, "projects:list", {}) as { _id: string }[];
  const threads = call(app, "threads:list", { project: project!._id }) as { _id: string }[];
  return { project: project!._id, threads: threads.map(({ _id }) => _id) };
}

/** Has a Backup restored as the page in Settings does, and waits until the app is open again. */
export async function restored(app: App, backup: string) {
  // The app may have closed the last connection while a command held this process up, which it has to hear first.
  await sleep(100);
  const answer = await fetch(`${app.url}/backups/${backup}/restore`, { method: "POST" });
  expect([answer.status, await answer.text()]).toEqual([202, ""]);
  expect(await (await fetch(app.url)).text()).toContain("<h1>Restoring</h1>");
  await answers(app);
  // Or it would have opened with what was there before.
  const list = (await (await fetch(`${app.url}/backups`, { method: "POST" })).json()) as object;
  expect(list).toMatchObject({ notRestored: null });
}

/** Sends a message that tells the fake how to answer it. */
export function send(app: App, thread: string, text: string, steps: Step[]) {
  call(app, "messages:send", { thread, text: `${text}\n\`\`\`script\n${JSON.stringify(steps)}\n\`\`\`` });
}

/** Waits until the last message in the Thread is a reply like this. */
export const replies = (app: App, thread: string, reply: object, timeout = 20_000) =>
  vi.waitFor(
    () => {
      const args = { thread, paginationOpts: { numItems: 1, cursor: null } };
      const { page } = call(app, "messages:list", args) as { page: object[] };
      expect(page[0]).toMatchObject({ role: "tutor", ...reply });
    },
    { timeout, interval: 500 },
  );

/** Everything in the install as Convex itself exports it: each table's records, and each stored file. */
export function everythingIn(app: App) {
  const name = `${app.project}.zip`;
  const whole = `/backups/${name}`;
  const command = ["export", "--include-file-storage", "--path", whole];
  script(app, `import { convex } from "./server/convex.ts"; await convex(${JSON.stringify(command)});`);
  const folder = unzipped(path.join(app.backups, name));
  // Convex won't write over it the next time.
  fs.rmSync(path.join(app.backups, name));
  const inside = recordsAndFilesIn(folder);
  fs.rmSync(folder, { recursive: true });
  return inside;
}

/** The records and stored files in an unpacked export of Convex's. */
export function recordsAndFilesIn(folder: string) {
  const tables: Record<string, string[]> = {};
  const files: Record<string, string> = {};
  for (const inside of fs.readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    const [table, file] = inside.split("/");
    // The numbers that Convex gives the tables, which are its own affair.
    if (!table || !file || table === "_tables" || file === "generated_schema.jsonl") continue;
    const content = fs.readFileSync(path.join(folder, inside));
    if (file !== "documents.jsonl") files[file] = content.toString("base64");
    else {
      const records = content.toString().split("\n").filter(Boolean);
      // Where Convex keeps a stored file, which is new in each install.
      tables[table] = records.map((line) => line.replace(/,"internalId":"[^"]*"/, "")).toSorted();
    }
  }
  return { tables, files };
}

/** Unpacks a zip into a new folder, which is the caller's to remove. */
export function unzipped(zip: string) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-zip-"));
  // Not with unzip, which fails over the dates that Convex leaves empty.
  execFileSync("python3", ["-m", "zipfile", "-e", zip, folder]);
  return folder;
}
