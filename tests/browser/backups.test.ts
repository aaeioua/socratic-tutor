import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ElementHandle, Page } from "puppeteer-core";
import { expect, onTestFinished, test, vi } from "vitest";
import { call, recordsAndFilesIn, copiesOf, everythingIn, script, unzipped } from "../install/installs";
import { APP_URL, createProject, openBrowser, restartWith, SHARED, waitForText } from "./app";

test("the Learner downloads a Backup from Settings, and everything in the app is in it", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-download-"));
  const browser = await openBrowser();
  onTestFinished(async () => {
    await browser.close();
    fs.rmSync(folder, { recursive: true });
  });
  const context = await browser.createBrowserContext({ downloadBehavior: { policy: "allow", downloadPath: folder } });
  const page = await context.newPage();
  await createProject(page, "Backed up");
  // Or what goes on after the Backup would make the app differ from it.
  // The tests before this one leave some that failed.
  await expect.poll(() => everythingIn(SHARED).tables.jobs!.filter((job) => !/"status":"(done|failed)"/.test(job)), { timeout: 30_000 }).toEqual([]);
  // Without any, one is made on start.
  for (const name of copiesOf(SHARED)) fs.rmSync(path.join(SHARED.backups, name), { recursive: true });
  await restartWith({});
  await vi.waitFor(() => expect(copiesOf(SHARED)).toHaveLength(1), { timeout: 60_000, interval: 500 });
  const [copy] = copiesOf(SHARED) as [string];

  await page.goto(APP_URL);
  await page.locator("::-p-aria([role='link'][name='Settings'])").click();
  await page.locator("::-p-aria([role='tab'][name='Backups'])").click();
  await waitForText(page, "Last backup: ");
  expect(new URL(page.url()).pathname).toBe("/settings/backups");
  await page.locator("button[aria-label^='Download the backup of']").click();

  const name = `socratic-tutor-backup-${copy}.zip`;
  await expect.poll(() => fs.readdirSync(folder), { timeout: 20_000 }).toEqual([name]);
  // Firefox gives the file its name before all of it is there.
  const isWhole = () => fs.readFileSync(path.join(folder, name)).includes("PK\u0005\u0006");
  await expect.poll(isWhole, { timeout: 20_000 }).toBe(true);
  expect(new URL(page.url()).pathname).toBe("/settings/backups");

  const whole = unzipped(path.join(folder, name));
  const tables = unzipped(path.join(whole, copy, "data.zip"));
  onTestFinished(() => {
    for (const unpacked of [whole, tables]) fs.rmSync(unpacked, { recursive: true });
  });
  const now = everythingIn(SHARED);
  const { _storage: _listed, ...records } = now.tables;
  expect(records.projects!.some((project) => project.includes("Backed up"))).toBe(true);
  expect(recordsAndFilesIn(tables).tables).toEqual(records);
  const saved = fs.readdirSync(path.join(whole, "files"));
  const contents = new Map(
    Object.values(now.files).map((file) => {
      const content = Buffer.from(file, "base64");
      return [createHash("sha256").update(content).digest("hex"), content];
    }),
  );
  expect(saved.toSorted()).toEqual([...contents.keys()].toSorted());
  for (const [hash, content] of contents) {
    expect(fs.readFileSync(path.join(whole, "files", hash)).equals(content)).toBe(true);
  }
}, 200_000);

test("the Learner restores a Backup from the folder and from a file, and every open tab follows", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-restore-"));
  const browser = await openBrowser();
  onTestFinished(async () => {
    await browser.close();
    fs.rmSync(folder, { recursive: true });
  });
  const page = await browser.newPage();
  await createProject(page, "Before the backup");
  for (const name of copiesOf(SHARED)) fs.rmSync(path.join(SHARED.backups, name), { recursive: true });
  await restartWith({});
  await vi.waitFor(() => expect(copiesOf(SHARED)).toHaveLength(1), { timeout: 60_000, interval: 500 });
  const [copy] = copiesOf(SHARED) as [string];
  const file = path.join(folder, "backup.zip");
  fs.writeFileSync(file, Buffer.from(await (await fetch(`${APP_URL}/backups/${copy}`, { method: "POST" })).arrayBuffer()));
  const damaged = path.join(folder, "damaged.zip");
  fs.writeFileSync(damaged, fs.readFileSync(file).subarray(0, -1000));
  const other = await browser.newPage();
  const projects = async () => (call(SHARED, "projects:list", {}) as { name: string }[]).map(({ name }) => name);
  // Also in the tab behind, which draws nothing, so that what waits for a drawing never ends there.
  const shows = (tab: Page, text: string, timeout: number) =>
    vi.waitFor(async () => expect(await tab.evaluate(() => document.body.innerText)).toContain(text), { timeout, interval: 200 });
  const replaceEverything = async () => {
    await waitForText(page, "This replaces everything in the app, in every project");
    await waitForText(page, "What is there now is backed up first");
    await page.locator("::-p-aria([role='button'][name='Replace everything'])").click();
    await Promise.all([page, other].map((tab) => shows(tab, "The app opens by itself when it is done.", 20_000)));
    await Promise.all([page, other].map((tab) => shows(tab, "New project", 120_000)));
  };

  await createProject(other, "After the backup");
  await page.bringToFront();
  await page.goto(`${APP_URL}/settings/backups`);
  await page.locator("button[aria-label^='Restore the backup of']").click();
  await replaceEverything();
  expect(await projects()).toContain("Before the backup");
  expect(await projects()).not.toContain("After the backup");

  await other.bringToFront();
  await createProject(other, "Later still");
  await page.bringToFront();
  await page.goto(`${APP_URL}/settings/backups`);
  await waitForText(page, "Restore a downloaded backup");
  const input = (await page.waitForSelector("main input[type=file]")) as ElementHandle<HTMLInputElement>;
  await input.uploadFile(damaged);
  await waitForText(page, "This file isn't a backup from this app, or a part of it didn't arrive. Nothing has changed.");
  await input.uploadFile(file);
  await replaceEverything();
  expect(await projects()).toContain("Before the backup");
  expect(await projects()).not.toContain("Later still");
  expect(new URL(page.url()).pathname).toBe("/settings/backups");
}, 300_000);

test.each(["computer", "phone"] as const)("on a %s, the line about a failed Backup leads to the tab, also from another tab", async (device) => {
  const fail = (failedAt: number | null) =>
    script(SHARED, `import { thisInstall } from "./server/install.ts"; await thisInstall.setFailedAt(${failedAt});`);
  const browser = await openBrowser("light", device);
  onTestFinished(async () => {
    await browser.close();
    fail(null);
  });
  fail(Date.now());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/settings`);
  await page.locator("::-p-aria([role='tab'][name='On your phone'])").click();
  await waitForText(page, "At home");
  if (device === "phone") await page.locator("::-p-aria([role='button'][name='Open the menu'])").click();

  // The left column itself is hidden there.
  await page.locator(`${device === "phone" ? "[role=dialog]" : "body"} p[role=status] a`).click();

  await waitForText(page, "The disk may be full");
  expect(new URL(page.url()).pathname).toBe("/settings/backups");
  await expect.poll(() => page.$("[role=dialog]")).toBeNull();
  expect(await page.$eval("[role=tab][aria-selected=true]", (tab) => tab.textContent)).toBe("Backups");
});
