import type { Browser, Page } from "puppeteer-core";
import { afterEach, beforeEach, expect, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

const button = (name: string) => `::-p-aria([role='button'][name="${name}"])`;
const FIND = "Find every chapter's concepts…";
const READ = "Read every page closely…";

let browser: Browser;
let page: Page;
beforeEach(async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(10_000);
});
afterEach(() => browser.close());

/** Adds a book of three Chapters of two pages, with maths on each page or on none. */
async function addBook({ hasMaths }: { hasMaths: boolean }) {
  await page.goto(`${APP_URL}/new`);
  const maths = hasMaths ? [{ text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }] : [];
  const pages = Array.from({ length: 6 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), ...maths]);
  const outline = ["Groups", "Rings", "Fields"].map((title, i) => ({ level: 1, title, page: i * 2 }));
  await chooseFile(page, "Algebra.pdf", makePdf(pages, { outline }));
  await waitForText(page, "6 pages, 3 chapters");
}

const hasNo = (text: string) =>
  page.waitForFunction((text) => !document.body.innerText.includes(text), { timeout: 30_000 }, text);

test("every Chapter's Concepts are found, with a stop in between, and a Chapter then starts at once", async () => {
  await addBook({ hasMaths: true });
  await page.locator(button(FIND)).click();
  await waitForText(page, "3 chapters are still to do.");
  await page.locator(button("Cancel")).click();
  await hasNo("3 chapters are still to do.");
  await page.locator(button(FIND)).click();
  await page.locator(button("Find them")).click();
  await waitForText(page, "0 of 3 chapters");
  await page.locator(button("Stop, and keep what's done")).click();

  await page.locator(button(FIND)).setTimeout(30_000).click();
  await waitForText(page, "2 chapters are still to do.");
  await page.locator(button("Find them")).click();
  // The progress is still there after the page is loaded again.
  await waitForText(page, "of 2 chapters");
  await page.reload();
  await waitForText(page, "of 2 chapters");
  await hasNo("Finding every chapter's concepts…");
  await hasNo("Finishing what was begun…");
  expect(await page.$(button(FIND))).toBeNull();

  await page.locator(button("Start Rings")).click();
  await waitForText(page, "You could begin with");
}, 90_000);

test("the pages are counted before they are read, and then the button is gone", async () => {
  await addBook({ hasMaths: true });
  await page.locator(button(READ)).click();
  await waitForText(page, "6 pages are still to do");
  await page.locator(button("Read them")).click();
  await waitForText(page, "of 6 pages");
  await hasNo("of 6 pages");
  expect(await page.$(button(READ))).toBeNull();
}, 90_000);

test("a book with no page to read closely has no button for it", async () => {
  await addBook({ hasMaths: false });
  await page.locator(button(FIND)).wait();
  // It isn't there while the pages are counted either.
  for (let i = 0; i < 10; i++) {
    expect(await page.$(button(READ))).toBeNull();
    await new Promise((resolve) => void setTimeout(resolve, 500));
  }
}, 90_000);
