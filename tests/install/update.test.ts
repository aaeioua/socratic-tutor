// An install with data goes to a later version and back, meets a conversion that breaks,
// and loses its data. The later versions are this one with other tables.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { openBrowser, waitForText } from "../browser/app";
import { composeOn, newApp, remove } from "../browser/compose";
import type { App } from "../browser/compose";
import { asks, judged } from "../fakeModel";
import { answers, call, copiesOf, everythingIn, replies, run, send, threadsOf } from "./installs";

const APP = await newApp("update");
const RESTORE = "::-p-aria([role='button'][name='Restore that backup'])";
const LONG = 150_000;

// Every message gets a number of words, which the tables of these versions ask for.
const COUNTS = `messages: async (db, { _id, shown }) => await db.patch(_id, { words: String(shown).split(" ").length })`;
const BREAKS = `messages: async (db, { _id }) => { throw new Error("The message " + _id + " doesn't fit."); }`;

const versions = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-versions-"));

/** This app with these conversions added at the end. */
function later(name: string, ...added: string[]): App {
  const folder = path.join(versions, name);
  fs.mkdirSync(folder);
  const change = (file: string, from: string, to: string) => {
    const text = fs.readFileSync(`convex/${file}`, "utf8");
    if (!text.includes(from)) throw new Error(`convex/${file} has no "${from}" any more.`);
    fs.writeFileSync(path.join(folder, file), text.replace(from, () => to));
  };
  change("schema.ts", "messages: ownedTable({", "messages: ownedTable({ words: v.number(),");
  change("conversions.ts", "/** The version of the data", `CONVERSIONS.push(${added.map((one) => `{ ${one} }`).join(", ")});\n\n/** The version of the data`);
  return { ...APP, version: folder };
}

/** Until it answers, if only with a status page. Before that, Docker accepts a connection and drops it. */
async function start(app: App) {
  composeOn(app, ["up", "-d", "--force-recreate"]);
  await vi.waitFor(() => fetch(app.url), { timeout: 30_000, interval: 200 });
}

let browser: Browser;
let page: Page;
beforeAll(async () => {
  remove(APP);
  await start(APP);
  browser = await openBrowser();
  page = await browser.newPage();
  await answers(APP);
}, 240_000);
afterAll(async () => {
  await browser.close();
  remove(APP);
  fs.rmSync(versions, { recursive: true });
});

type Everything = ReturnType<typeof everythingIn>;

/** What was there before and isn't any more, whatever has been added since. */
function missingFrom(now: Everything, before: Everything) {
  // The version changes with an update.
  const tables = Object.keys(before.tables).filter((table) => table !== "version");
  return [
    ...tables.flatMap((table) => before.tables[table]!.filter((record) => !now.tables[table]?.includes(record))),
    ...Object.keys(before.files).filter((file) => now.files[file] !== before.files[file]),
  ];
}

test("an update converts the data, and going back, a broken update and missing data lose nothing", async () => {
  run(APP, "app", "load-sample");
  const { project, threads } = threadsOf(APP);
  const [talked, talking] = threads as [string, string];
  send(APP, talked, "Hello", [judged("other"), "What is a coset?", asks(1, "What is a coset?")]);
  await replies(APP, talked, { status: "complete" });
  // Which is a result in the log.
  send(APP, talked, "A group", [judged("wrong"), "Not quite."]);
  await replies(APP, talked, { status: "complete" });
  const before = everythingIn(APP);
  // The next message changes when this Thread was last used.
  before.tables.threads = before.tables.threads!.filter((record) => !record.includes(`"_id":"${talking}"`));
  // And what was asked for this month.
  expect(before.tables.spending).toHaveLength(1);
  before.tables.spending = [];
  expect(before.tables.log).toHaveLength(1);
  expect(Object.keys(before.files)).toHaveLength(1);
  const thread = `${APP.url}/projects/${project}/threads/${talked}`;

  // The update comes while a reply is being written.
  send(APP, talking, "Go on", [judged("other"), "Half of it", 15_000, " and the rest."]);
  await replies(APP, talking, { status: "writing", shown: "Half of it" });
  const version = Number(JSON.parse(before.tables.version![0]!).data);
  await start(later("next", COUNTS));
  await page.goto(APP.url);
  await answers(APP);
  await page.goto(thread);
  await waitForText(page, "Not quite.", LONG);
  const updated = everythingIn(APP);
  const words = updated.tables.messages!.map((line) => (JSON.parse(line) as { words?: number }).words);
  expect(words).toHaveLength(6);
  expect(words.every((count) => typeof count === "number")).toBe(true);
  const uncounted = updated.tables.messages!.map((line) => line.replace(/,"words":\d+(\.\d+)?/, ""));
  expect(missingFrom({ ...updated, tables: { ...updated.tables, messages: uncounted } }, before)).toEqual([]);
  const beforeUpdate = copiesOf(APP).at(-1)!;

  // Going back.
  await start(APP);
  await page.goto(APP.url);
  await waitForText(page, "This version is older than your data", LONG);
  await page.locator(RESTORE).click();
  await answers(APP);
  await waitForText(page, "New project", LONG);
  expect(missingFrom(everythingIn(APP), before)).toEqual([]);
  expect(copiesOf(APP)).toEqual(expect.arrayContaining([beforeUpdate]));
  expect(copiesOf(APP).at(-1)).not.toBe(beforeUpdate);
  // The reply was half written in that Backup, and a Thread from it goes on.
  await replies(APP, talking, { status: "complete", shown: "Half of it and the rest." }, 60_000);
  send(APP, talked, "And now?", [judged("other"), "Now this."]);
  await replies(APP, talked, { status: "complete", shown: "Now this." });
  const wentOn = everythingIn(APP);

  // One that breaks after another that worked.
  const broken = later("broken", COUNTS, BREAKS);
  await start(broken);
  await page.goto(APP.url);
  await waitForText(page, `The update to version ${version + 2} didn't finish. Nothing is lost: a backup was made just before it.`, LONG);
  await waitForText(page, "doesn't fit.");
  // Trying again, now that the first of the two conversions is done, comes to the same.
  const beforeBroken = copiesOf(APP);
  composeOn(broken, ["restart", "app"]);
  await vi.waitFor(async () => expect(await (await fetch(APP.url)).text()).toContain("Starting"), 30_000);
  await page.goto(APP.url);
  await waitForText(page, "Nothing is lost: a backup was made just before it.", LONG);
  expect(copiesOf(APP)).toEqual(beforeBroken);
  await start(APP);
  await page.goto(APP.url);
  await waitForText(page, "This version is older than your data", LONG);
  await page.locator(RESTORE).click();
  await answers(APP);
  expect(missingFrom(everythingIn(APP), wentOn)).toEqual([]);

  // As when Convex sets the data aside, or somebody deletes it.
  composeOn(APP, ["stop"]);
  composeOn(APP, ["run", "--rm", "-T", "--no-deps", "--entrypoint", "sh", "convex", "-c", "rm -rf /convex/data/*"]);
  await start(APP);
  await page.goto(APP.url);
  await waitForText(page, "Your data is missing", LONG);
  await page.locator(RESTORE).click();
  await answers(APP);
  expect(call(APP, "projects:list", {})).toHaveLength(1);
  expect(missingFrom(everythingIn(APP), wentOn)).toEqual([]);
});
