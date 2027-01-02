import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ElementHandle } from "puppeteer-core";
import { expect, onTestFinished, test, vi } from "vitest";
import { asks, judged } from "../fakeModel";
import { unzipped } from "../install/installs";
import { APP_URL, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

test("the Learner exports a Project, and reads what is in the zip without the app", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-export-"));
  const browser = await openBrowser();
  onTestFinished(async () => {
    await browser.close();
    fs.rmSync(folder, { recursive: true });
  });
  const context = await browser.createBrowserContext({ downloadBehavior: { policy: "allow", downloadPath: folder } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();

  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
  await page.goto(APP_URL);
  await press("link", "Abstract Algebra (sample)");
  await waitForText(page, "9 new concepts are on your map.");
  await sendMessage(page, "Hi", [judged("other"), "Is $x^2$ a coset?", asks(1, String.raw`What is $\frac{a}{b}$?`)]);
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("a coset?"), 10_000);
  const photo = path.join(folder, "work.jpg");
  const drawn = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 400 });
    canvas.getContext("2d")!.fillRect(0, 0, 300, 400);
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  });
  fs.writeFileSync(photo, Buffer.from(drawn, "base64"));
  const input = (await page.waitForSelector("main input[type=file][multiple]")) as ElementHandle<HTMLInputElement>;
  await input.uploadFile(photo);
  await press("button", "Read the photo");
  await page.waitForSelector("ul[aria-label='Photos to send'] ol .katex");
  fs.rmSync(photo);
  await sendMessage(page, "It is <b>this</b>.", [judged("right"), "It is."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("It is."), 10_000);

  await press("link", "Project settings");
  await waitForText(page, "Your books and other sources are left out.");
  const [book] = await page.$$eval("ul[aria-label='Left out'] a", (all) => all.map((one) => one.href));
  expect(book).toMatch(/\/projects\/[^/]+\/sources\/[^/]+$/);
  await press("button", "Export project");
  await expect.poll(() => fs.readdirSync(folder), { timeout: 20_000 }).toEqual([expect.stringMatching(/^Abstract Algebra \(sample\) export \d{4}-\d\d-\d\d\.zip$/)]);
  const zip = path.join(folder, fs.readdirSync(folder)[0]!);
  const isWhole = () => fs.readFileSync(zip).includes("PK\u0005\u0006");
  await expect.poll(isWhole, { timeout: 20_000 }).toBe(true);
  // Another program than the one that made it finds nothing wrong with it.
  expect(execFileSync("python3", ["-m", "zipfile", "-t", zip], { encoding: "utf8" })).not.toContain("corrupted");

  const inside = unzipped(zip);
  onTestFinished(() => fs.rmSync(inside, { recursive: true }));
  const threads = fs.readdirSync(path.join(inside, "threads")).filter((name) => name.endsWith(".md"));
  const texts = threads.map((name) => fs.readFileSync(path.join(inside, "threads", name), "utf8"));
  const text = texts.find((one) => one.includes("It is <b>this</b>."))!;
  expect(text).toContain("> Is $x^2$ a coset?");
  const [, sent] = /!\[Photo 1\]\((photos\/[^)]+\.jpg)\)/.exec(text)!;
  expect([...fs.readFileSync(path.join(inside, "threads", sent!)).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);

  const record = await context.newPage();
  const problems: string[] = [];
  record.on("console", (message) => problems.push(message.text()));
  await record.goto(pathToFileURL(path.join(inside, "learner-model.html")).href);
  const shown = await record.evaluate(() => document.body.innerText);
  expect(shown).toContain("It is <b>this</b>.");
  expect(shown).toContain("Passed");
  // The browser draws the fraction itself, one part above the other.
  const [above, below] = await record.$eval("mfrac", (fraction) => [...fraction.children].map((one) => one.getBoundingClientRect().y));
  expect(above).toBeLessThan(below!);
  expect(problems).toEqual([]);
});
