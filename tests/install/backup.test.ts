// Two whole installs: one with data, and an empty one that is given its Backup.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { SHARED as FULL } from "../browser/app";
import { composeOn, newApp, remove } from "../browser/compose";
import { asks, judged, OPENROUTER_URL } from "../fakeModel";
import { GOOD_KEY, KEY_WITHOUT_CAP } from "../fakeOpenRouter";
import { answers, call, copiesOf, everythingIn, replies, restored, run, script, send, setVariable, threadsOf, unzipped } from "./installs";

const EMPTY = await newApp("empty");

const SIGN_IN = "planted-claude-sign-in";
const PASSWORD = "planted $password # here";

beforeAll(async () => {
  remove(EMPTY);
  // Now, because an empty Convex can take a minute to start.
  composeOn(EMPTY, ["up", "-d"]);
  run(FULL, "app", "load-sample");
  run(FULL, "app", "sh", "-c", `echo ${SIGN_IN} > /claude/.credentials.json`);
  setVariable(FULL, "OPENROUTER_URL", OPENROUTER_URL);
  call(FULL, "openRouterKey:save", { key: GOOD_KEY });
  const thread = threadsOf(FULL).threads[0]!;
  send(FULL, thread, "Hello", [judged("other"), "What is a coset?", asks(1, "What is a coset?")]);
  await replies(FULL, thread, { status: "complete" });
  // Which is a result in the log.
  send(FULL, thread, "A group", [judged("wrong"), "Not quite."]);
  await replies(FULL, thread, { status: "complete" });
});

afterAll(async () => {
  remove(EMPTY);
  // The tests in the browsers share it.
  call(FULL, "openRouterKey:remove", {});
  setVariable(FULL, "OPENROUTER_URL");
  composeOn(FULL, ["up", "-d", "--force-recreate"]);
  await answers(FULL);
}, 200_000);

/** Signs in and downloads a Backup. Returns it, and a new folder that it is unpacked into. */
async function download(copy: string) {
  const body = new URLSearchParams({ password: PASSWORD });
  const signedIn = await fetch(`${FULL.url}/sign-in`, { method: "POST", body, redirect: "manual" });
  expect(signedIn.status).toBe(303);
  const cookie = signedIn.headers.get("set-cookie")!.split(";")[0]!;
  const answer = await fetch(`${FULL.url}/backups/${copy}`, { method: "POST", headers: { cookie } });
  expect(answer.status).toBe(200);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-download-"));
  const zip = path.join(folder, "backup.zip");
  const whole = Buffer.from(await answer.arrayBuffer());
  fs.writeFileSync(zip, whole);
  const unpacked = unzipped(zip);
  fs.rmSync(folder, { recursive: true });
  return { whole, unpacked };
}

test("a Backup made on start holds everything and no secret, belongs to who started the app, and its download is restored into an empty install", async () => {
  // As the person who started it, who may delete all of it.
  for (const name of fs.readdirSync(FULL.backups)) fs.rmSync(path.join(FULL.backups, name), { recursive: true });
  composeOn({ ...FULL, password: PASSWORD }, ["up", "-d", "--force-recreate"]);
  await vi.waitFor(() => expect(copiesOf(FULL)).toHaveLength(1), { timeout: 120_000, interval: 500 });
  const [copy] = copiesOf(FULL) as [string];

  const all = fs.readdirSync(FULL.backups, { recursive: true, encoding: "utf8" }).map((name) => path.join(FULL.backups, name));
  expect(all.filter((name) => fs.statSync(name).uid !== os.userInfo().uid)).toEqual([]);

  // The keys, the sign-in and the app's own secrets, each as it is where it is kept.
  const secrets = {
    openRouter: script(FULL, `import { convex } from "./server/convex.ts"; console.log(await convex(["env", "get", "OPENROUTER_API_KEY"]));`),
    password: PASSWORD,
    signInKey: (JSON.parse(run(FULL, "app", "cat", "/state/sign-in.json")) as { key: string }).key,
    signIn: run(FULL, "app", "cat", "/claude/.credentials.json"),
    adminKey: run(FULL, "app", "cat", "/keys/admin_key").split("|").at(-1)!,
    instance: run(FULL, "convex", "cat", "/convex/data/credentials/instance_secret"),
    signing: (JSON.parse(run(FULL, "app", "cat", "/state/auth-key.json")) as { d: string }).d,
    model: script(
      FULL,
      `import { convex } from "./server/convex.ts"; console.log(await convex(["env", "get", "MODEL_SECRET"]));`,
    ),
  };
  const { whole, unpacked: downloaded } = await download(copy);
  const tables = unzipped(path.join(downloaded, copy, "data.zip"));
  const isIn = (folder: string) => fs.readdirSync(folder, { recursive: true, encoding: "utf8" }).map((name) => path.join(folder, name));
  const contents = [...all, ...isIn(downloaded), ...isIn(tables)]
    .filter((name) => fs.statSync(name).isFile())
    .map((name) => fs.readFileSync(name));
  fs.rmSync(tables, { recursive: true });
  const isKept = (text: string) => contents.some((content) => content.includes(text));
  // Or a search that finds nothing anywhere would pass.
  expect(isKept("Not quite.")).toBe(true);
  expect(Object.entries(secrets).filter(([, secret]) => secret.length < 16)).toEqual([]);
  expect(Object.entries(secrets).filter(([, secret]) => isKept(secret))).toEqual([]);
  // The app was made anew since this was entered, as in an update.
  expect(secrets.openRouter).toBe(GOOD_KEY);
  expect(call(FULL, "openRouterKey:get", {})).toEqual({
    lastFour: GOOD_KEY.slice(-4),
    hasCap: true,
    cap: { limit: 10, left: 6.6, period: "monthly", resetsAt: Date.UTC(2100, 0) },
    free: { left: 50, limit: 50, resetsAt: expect.any(Number) as number },
    isMissing: false,
  });

  // Neither is it where the app's functions could read it, nor in the log.
  const variables = script(FULL, `import { convex } from "./server/convex.ts"; console.log(await convex(["env", "list"]));`);
  expect(variables).toContain(secrets.model);
  expect(variables).not.toContain(PASSWORD);
  const log = composeOn(FULL, ["logs"], ["ignore", "pipe", "pipe"]);
  expect(log).toContain("serving");
  expect(log).not.toContain(PASSWORD);
  expect(log).not.toContain(GOOD_KEY);

  const before = everythingIn(FULL);
  const filled = Object.keys(before.tables).filter((table) => before.tables[table]!.length > 0);
  expect(filled).toEqual(expect.arrayContaining(["projects", "sources", "pages", "concepts", "threads", "messages", "log"]));
  expect(Object.keys(before.files)).toHaveLength(1);

  await answers(EMPTY);
  fs.rmSync(downloaded, { recursive: true });
  const cutOff = await fetch(`${EMPTY.url}/backups`, { method: "PUT", body: whole.subarray(0, -1000) });
  expect(cutOff.status).toBe(422);
  const taken = await fetch(`${EMPTY.url}/backups`, { method: "PUT", body: whole });
  expect(taken.status).toBe(200);
  await restored(EMPTY, `uploaded/${((await taken.json()) as { id: string }).id}`);
  expect(fs.readdirSync(EMPTY.backups).filter((name) => name.includes("partial"))).toEqual([]);

  const after = everythingIn(EMPTY);
  const counts = (tables: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(tables).map(([table, records]) => [table, records.length]));
  expect(counts(after.tables)).toEqual(counts(before.tables));
  expect(after).toEqual(before);
  // So that the Learner hears that it has to be entered again.
  expect(call(EMPTY, "openRouterKey:get", {})).toEqual({ isMissing: true });
});

test("a Backup in the folder replaces what came since, which is backed up, and the keys stay", async () => {
  // The app that the test before this one has filled.
  const [copy] = copiesOf(EMPTY) as [string];
  const before = everythingIn(EMPTY);
  run(EMPTY, "app", "sh", "-c", `echo ${SIGN_IN} > /claude/.credentials.json`);
  setVariable(EMPTY, "OPENROUTER_URL", OPENROUTER_URL);
  // The Backup knows of another, which has a spending limit.
  call(EMPTY, "openRouterKey:save", { key: KEY_WITHOUT_CAP });
  const [thread, other] = threadsOf(EMPTY).threads as [string, string];
  send(EMPTY, thread, "Since then", [judged("other"), "This goes."]);
  await replies(EMPTY, thread, { status: "complete", shown: "This goes." });
  send(EMPTY, other, "Go on", [judged("other"), "Half of it", 20_000, " and the rest."]);
  await replies(EMPTY, other, { status: "writing", shown: "Half of it" });

  await restored(EMPTY, copy);

  const after = everythingIn(EMPTY);
  // The settings say what the key can do now.
  expect({ ...after.tables, settings: [] }).toEqual({ ...before.tables, settings: [] });
  expect(after.files).toEqual(before.files);
  expect(call(EMPTY, "openRouterKey:get", {})).toMatchObject({ lastFour: KEY_WITHOUT_CAP.slice(-4), hasCap: false, isMissing: false });
  expect(run(EMPTY, "app", "cat", "/claude/.credentials.json")).toBe(SIGN_IN);

  // What was there has become the newest, and its half-written reply is written again.
  const newest = copiesOf(EMPTY).at(-1)!;
  expect(newest).not.toBe(copy);
  await restored(EMPTY, newest);
  await replies(EMPTY, thread, { status: "complete", shown: "This goes." });
  await replies(EMPTY, other, { status: "complete", shown: "Half of it and the rest." }, 60_000);
});
