// Two whole installs: one with data, and an empty one that is given its Backup.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { appNamed, composeOn, remove, SHARED as FULL } from "../browser/compose";
import type { App } from "../browser/compose";
import { asks, judged } from "../fakeModel";

const EMPTY = appNamed("socratic-tutor-test-empty", "http://localhost:3998");

const SIGN_IN = "planted-claude-sign-in";

const run = (app: App, ...command: string[]) =>
  composeOn(app, ["exec", "-T", ...command], ["ignore", "pipe", "inherit"]).trim();

/** Runs a script in the app's container, with the app's own modules. */
const script = (app: App, code: string) => run(app, "app", "node", "--input-type=module", "-e", code);

/** Calls one of the app's functions as the Learner. */
const call = (name: string, args: object) => {
  const command = ["run", "--identity", '{"subject":"learner"}', name, JSON.stringify(args)];
  const code = `import { convex } from "./server/convex.ts"; console.log(await convex(${JSON.stringify(command)}));`;
  // It prints nothing for null.
  return JSON.parse(script(FULL, code) || "null") as unknown;
};

const answers = (app: App) =>
  vi.waitFor(async () => expect((await fetch(app.url)).ok).toBe(true), { timeout: 120_000, interval: 500 });

const copies = () => fs.readdirSync(FULL.backups).filter((name) => /^\d{4}-.*Z$/.test(name));

/** Everything in the install as Convex itself exports it: each table's records, and each stored file. */
function everythingIn(app: App) {
  const name = `${app.project}.zip`;
  const whole = `/backups/${name}`;
  const command = ["export", "--include-file-storage", "--path", whole];
  script(app, `import { convex } from "./server/convex.ts"; await convex(${JSON.stringify(command)});`);
  const folder = unzipped(path.join(app.backups, name));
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

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-"));

function unzipped(zip: string) {
  const folder = fs.mkdtempSync(path.join(temporary, "zip-"));
  // Not with unzip, which fails over the dates that Convex leaves empty.
  execFileSync("python3", ["-m", "zipfile", "-e", zip, folder]);
  return folder;
}

beforeAll(async () => {
  remove(EMPTY);
  // Now, because an empty Convex can take a minute to start.
  composeOn(EMPTY, ["up", "-d"]);
  run(FULL, "app", "load-sample");
  run(FULL, "app", "sh", "-c", `echo ${SIGN_IN} > /claude/.credentials.json`);
  const [project] = call("projects:list", {}) as { _id: string }[];
  const [thread] = call("threads:list", { project: project!._id }) as { _id: string }[];
  const says = async (text: string, steps: unknown[]) => {
    call("messages:send", { thread: thread!._id, text: `${text}\n\`\`\`script\n${JSON.stringify(steps)}\n\`\`\`` });
    await vi.waitFor(
      () => {
        const args = { thread: thread!._id, paginationOpts: { numItems: 1, cursor: null } };
        const { page } = call("messages:list", args) as { page: { role: string; status: string }[] };
        expect(page[0]).toMatchObject({ role: "tutor", status: "complete" });
      },
      { timeout: 20_000, interval: 500 },
    );
  };
  await says("Hello", [judged("other"), "What is a coset?", asks(1, "What is a coset?")]);
  // Which is a result in the log.
  await says("A group", [judged("wrong"), "Not quite."]);
});

afterAll(() => {
  remove(EMPTY);
  fs.rmSync(temporary, { recursive: true });
});

test("a Backup made on start holds everything and no secret, belongs to who started the app, and loads into an empty install", async () => {
  // As the person who started it, who may delete all of it.
  for (const name of fs.readdirSync(FULL.backups)) fs.rmSync(path.join(FULL.backups, name), { recursive: true });
  composeOn(FULL, ["restart", "app"]);
  await vi.waitFor(() => expect(copies()).toHaveLength(1), { timeout: 120_000, interval: 500 });
  const [copy] = copies() as [string];

  const all = fs.readdirSync(FULL.backups, { recursive: true, encoding: "utf8" }).map((name) => path.join(FULL.backups, name));
  expect(all.filter((name) => fs.statSync(name).uid !== os.userInfo().uid)).toEqual([]);

  // The keys, the sign-in and the app's own secrets, each as it is where it is kept.
  const secrets = {
    signIn: run(FULL, "app", "cat", "/claude/.credentials.json"),
    adminKey: run(FULL, "app", "cat", "/keys/admin_key").split("|").at(-1)!,
    instance: run(FULL, "convex", "cat", "/convex/data/credentials/instance_secret"),
    signing: (JSON.parse(run(FULL, "app", "cat", "/state/auth-key.json")) as { d: string }).d,
    model: script(
      FULL,
      `import { convex } from "./server/convex.ts"; console.log(await convex(["env", "get", "MODEL_SECRET"]));`,
    ),
  };
  const tables = unzipped(path.join(FULL.backups, copy, "data.zip"));
  const inside = fs.readdirSync(tables, { recursive: true, encoding: "utf8" }).map((name) => path.join(tables, name));
  const contents = [...all, ...inside]
    .filter((name) => fs.statSync(name).isFile())
    .map((name) => fs.readFileSync(name));
  const isKept = (text: string) => contents.some((content) => content.includes(text));
  // Or a search that finds nothing anywhere would pass.
  expect(isKept("Not quite.")).toBe(true);
  expect(Object.entries(secrets).filter(([, secret]) => secret.length < 16)).toEqual([]);
  expect(Object.entries(secrets).filter(([, secret]) => isKept(secret))).toEqual([]);

  const before = everythingIn(FULL);
  const filled = Object.keys(before.tables).filter((table) => before.tables[table]!.length > 0);
  expect(filled).toEqual(expect.arrayContaining(["projects", "sources", "pages", "concepts", "threads", "messages", "log"]));
  expect(Object.keys(before.files)).toHaveLength(1);

  await answers(EMPTY);
  fs.cpSync(path.join(FULL.backups, copy), path.join(EMPTY.backups, copy), { recursive: true });
  fs.cpSync(path.join(FULL.backups, "files"), path.join(EMPTY.backups, "files"), { recursive: true });
  script(EMPTY, `import { loadBackup } from "./server/loadBackup.ts"; await loadBackup("/backups", "${copy}");`);

  const after = everythingIn(EMPTY);
  const counts = (tables: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(tables).map(([table, records]) => [table, records.length]));
  expect(counts(after.tables)).toEqual(counts(before.tables));
  expect(after).toEqual(before);
});
