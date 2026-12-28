import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, Page } from "puppeteer-core";
import { expect, onTestFinished, test } from "vitest";
import { finds, judged } from "../fakeModel";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, sendMessage, waitForText } from "./app";

const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;
const link = (name: string) => `::-p-aria([role='link'][name='${name}'])`;
const PANEL = "aside[aria-label='Book and Concepts']";
const GONE = "The Source that this sentence cites has been removed, so the place it points to is gone.";

/** A page of a browser of its own, which saves what it downloads in the folder returned. */
async function open(device: "computer" | "phone" = "computer"): Promise<{ page: Page; browser: Browser; folder: string }> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-download-"));
  const browser = await openBrowser("light", device);
  onTestFinished(async () => {
    await browser.close();
    fs.rmSync(folder, { recursive: true });
  });
  const context = await browser.createBrowserContext({ downloadBehavior: { policy: "allow", downloadPath: folder } });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  return { page, browser, folder };
}

/** Waits for the one file in a folder, once all of it is there, and takes it away. */
async function downloaded(folder: string, size: number) {
  const whole = () => fs.readdirSync(folder).map((name) => ({ name, size: fs.statSync(path.join(folder, name)).size }));
  // Chrome can have written all of it before it gives the file its name.
  const named = expect.not.stringMatching(/\.crdownload$/) as string;
  await expect.poll(whole, { timeout: 20_000 }).toEqual([{ name: named, size }]);
  const [name] = fs.readdirSync(folder);
  const content = fs.readFileSync(path.join(folder, name!));
  fs.rmSync(path.join(folder, name!));
  return { name, content };
}

async function addBook(page: Page, name: string, cited: string) {
  const pages = Array.from({ length: 10 }, (_, i) => prose([...numberedWords(100, `${name}${i + 1}w`), ...(i === 2 ? cited.split(" ") : [])]));
  const titles = ["Preface", "Groups", "Rings", "Answers", "Index"];
  const outline = titles.map((title, i) => ({ level: 1, title, page: 2 * i }));
  await chooseFile(page, `${name}.pdf`, makePdf(pages, { outline }));
  await waitForText(page, "10 pages, 2 Chapters");
}

test.each(["computer", "phone"] as const)("on a %s, the original file is saved unchanged under the Source's name", async (device) => {
  const { page, folder } = await open(device);
  const large = makePdf([prose(numberedWords(100))], { padding: 67_000_000 });
  await chooseFile(page, "Käse_&_Co's.pdf", large);
  await waitForText(page, "1 page, ");
  const { pathname } = new URL(page.url());
  await page.locator(link("Download")).click();
  const saved = await downloaded(folder, large.length);
  expect(saved.name).toBe("Käse & Co's.pdf");
  expect(saved.content.equals(large)).toBe(true);
  // The page stays where it is.
  expect(new URL(page.url()).pathname).toBe(pathname);

  // One that couldn't be read can be saved too. Firefox has opened the saved file in a tab of its own.
  await page.bringToFront();
  await page.goto(`${APP_URL}/new`);
  const damaged = large.subarray(0, 60);
  await chooseFile(page, "Damaged.pdf", damaged);
  await waitForText(page, "This file is damaged.");
  await page.locator(link("Download")).click();
  const other = await downloaded(folder, damaged.length);
  expect(other.name).toBe("Damaged.pdf");
  expect(other.content.equals(damaged)).toBe(true);
}, 60_000);

test("a removed Source leaves its Thread, whose Citation says that it is gone, on a computer and on a phone", async () => {
  const { page } = await open();
  await addBook(page, "Algebra", "every coset has the same size");
  await page.locator(button("Start Groups")).click();
  await waitForText(page, "2 new Concepts are on your map.");
  const thread = page.url();
  await sendMessage(
    page,
    "Hi",
    [finds({ pages: ["p. 3"] })],
    [judged("other"), 'All **cosets** match in $G$ [p. 3 "every coset has the same size"].'],
  );
  await waitForText(page, "Something's wrong with this reply");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Idea on page 3")).click();
  await page.locator(button("I know this")).click();
  await waitForText(page, "Mastered");

  await page.locator("nav a[href*='/sources/']").click();
  await page.locator(button("Remove Source…")).click();
  await waitForText(page, "Of its Concepts, 1 goes and 1 stays.");
  await waitForText(page, "This removes its text and its file.");
  await waitForText(page, "Copies stay in older Backups for about a month.");
  await page.locator(button("Remove Source")).click();

  // The Project opens in its place, with the Thread.
  await page.waitForFunction((thread) => location.href === thread, {}, thread);
  await waitForText(page, "All cosets match in");
  const book = () => page.$eval(PANEL, (panel) => panel.innerText);
  await page.locator("::-p-aria([role='tab'][name='Book'])").click();
  expect(await book()).toContain("This Project has no book yet.");
  await page.locator("li[aria-label='Tutor'] .markdown button").click();
  await expect.poll(book).toContain(GONE);
  expect(await book()).toContain("All cosets match in");

  // Its Concept is still open there.
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await waitForText(page, "No Source teaches this any more.");
  await page.locator(button("All Concepts")).click();
  await expect.poll(book).toMatch(/No Source\s[^]*Idea on page 3/);
  expect(await book()).not.toContain("Idea on page 4");
  // The Thread goes on.
  await sendMessage(page, "And now?", [judged("other"), "Now we go on."]);
  await waitForText(page, "Now we go on.");

  // An open panel would cover the narrow page, and the entry it adds to the history would break off the reload.
  await page.locator(button("Close the panel")).click();
  await page.setViewport({ width: 390, height: 844 });
  await page.reload();
  await waitForText(page, "Now we go on.");
  await page.locator("li[aria-label='Tutor'] .markdown button").click();
  await page.waitForFunction((gone) => document.querySelector("[aria-label='The quoted lines']")?.textContent.includes(gone), {}, GONE);
}, 60_000);

test("with another Source left, a Concept of both stays under that one, also on the map", async () => {
  const { page } = await open();
  await addBook(page, "Algebra", "every coset has the same size");
  await page.locator(button("Start Groups")).click();
  await waitForText(page, "2 new Concepts are on your map.");
  await page.locator(link("Add a Source")).click();
  await page.waitForSelector(button("Choose a file"));
  await addBook(page, "Second", "two operations");
  await page.locator(button("Start Rings")).click();
  await waitForText(page, "1 already on your map, 1 new.");

  await page.locator("nav a[href*='/sources/']").click();
  await page.locator(button("Remove Source…")).click();
  await waitForText(page, "Of its Concepts, 1 goes and 1 stays.");
  await page.locator(button("Cancel")).click();
  await page.locator(button("Remove Source…")).click();
  await waitForText(page, "Of its Concepts, 1 goes and 1 stays.");
  await page.locator(button("Remove Source")).click();
  await page.waitForFunction(() => location.pathname.includes("/threads/"));
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  const panel = () => page.$eval(PANEL, (panel) => panel.innerText);
  await expect.poll(panel).toContain("Idea on page 3");
  expect(await panel()).toContain("Idea on page 6");
  expect(await panel()).not.toContain("Idea on page 4");
  expect(await panel()).not.toContain("No Source");
}, 60_000);
