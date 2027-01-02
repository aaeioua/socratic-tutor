// An install goes back to a version with an older Convex, and forward again.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { composeOn, newApp, remove } from "../browser/compose";
import type { App } from "../browser/compose";
import { judged } from "../fakeModel";
import { answers, copiesOf, everythingIn, replies, run, send, start, threadsOf } from "./installs";

const APP = await newApp("convex");
// From 2026-09-24. With newer data and no set-aside, it opens that and then refuses to load functions.
const OLDER: App = { ...APP, convex: { image: "ghcr.io/convex/convex-backend:d1770b1a2538c3beed7867e28dc652fdc1b99710", number: 1 } };
const IN_USE = /image: (ghcr\.io\/convex\/\S+)/.exec(fs.readFileSync("compose.yaml", "utf8"))![1]!;
const NEWER: App = { ...APP, convex: { image: IN_USE, number: 2 } };

beforeAll(async () => {
  remove(APP);
  await start(OLDER);
  await answers(APP);
}, 240_000);
afterAll(() => remove(APP));

/** Tells how long this took, which is for whoever reads the log. */
async function timed(what: string, task: () => Promise<unknown>) {
  const began = Date.now();
  await task();
  // Not with console.log, which a run that passes doesn't show.
  process.stderr.write(`${what}: ${((Date.now() - began) / 1000).toFixed(1)} s\n`);
}

const page = async () => (await fetch(APP.url)).text();

/** Goes back to the older Convex, until the app says so. */
async function goBack() {
  await start(OLDER);
  await vi.waitFor(async () => expect(await page()).toContain("This version has an older Convex than your data"), { timeout: 120_000, interval: 200 });
}

test("going back to an older Convex offers the last Backup it can open, and going forward keeps what was done meanwhile", async () => {
  run(APP, "app", "load-sample");
  const thread = threadsOf(APP).threads[0]!;
  send(APP, thread, "Hello", [judged("other"), "Before the update."]);
  await replies(APP, thread, { status: "complete" });
  // One is made on start if there is none.
  for (const name of copiesOf(APP)) fs.rmSync(path.join(APP.backups, name), { recursive: true });
  composeOn(OLDER, ["restart", "app"]);
  await vi.waitFor(() => expect(copiesOf(APP)).toHaveLength(1), { timeout: 120_000, interval: 500 });
  const daily = copiesOf(APP)[0]!;
  const before = everythingIn(APP);

  await timed("update to the newer Convex", async () => {
    await start(NEWER);
    await answers(APP);
  });
  // One is made at once under another Convex, which makes only one copy at a time.
  await vi.waitFor(() => expect(copiesOf(APP)).toHaveLength(2), { timeout: 60_000, interval: 500 });
  expect(everythingIn(APP)).toEqual(before);
  send(APP, thread, "Since then", [judged("other"), "After the update."]);
  await replies(APP, thread, { status: "complete", shown: "After the update." });
  const updated = everythingIn(APP);

  // As when the power fails, which leaves files of Convex's own behind.
  composeOn(NEWER, ["kill", "convex"]);
  // By mistake: nothing is restored, and the newer version has everything again.
  await goBack();
  await timed("forward again with nothing restored", async () => {
    await start(NEWER);
    await answers(APP);
  });
  expect(everythingIn(APP)).toEqual(updated);

  await timed("back to the older Convex, until the page", goBack);
  const offer = await page();
  expect(offer).not.toContain("missing");
  expect(offer).toContain(`action="/restore/${daily}"`);
  await timed("restoring into the older Convex", async () => {
    await fetch(`${APP.url}/restore/${daily}`, { method: "POST", redirect: "manual" });
    await answers(APP);
  });
  expect(everythingIn(APP)).toEqual(before);
  send(APP, thread, "Meanwhile", [judged("other"), "Under the older one."]);
  await replies(APP, thread, { status: "complete", shown: "Under the older one." });
  const meanwhile = everythingIn(APP);

  await timed("forward again with what was done meanwhile", async () => {
    await start(NEWER);
    await answers(APP);
  });
  expect(everythingIn(APP)).toEqual(meanwhile);
  send(APP, thread, "And now?", [judged("other"), "It goes on."]);
  await replies(APP, thread, { status: "complete", shown: "It goes on." });
});
