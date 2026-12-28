import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { groupPages, makeScan } from "../scan";
import { APP_URL, chooseFile, openBrowser, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  await page.goto(`${APP_URL}/new`);
  return () => context.close();
});

/** Each Source in the left column, with what it says beside it. */
function listed() {
  return page.$$eval("nav section:last-of-type li", (items) =>
    items.slice(0, -1).map((item) => item.innerText.replace("\n", ": ")),
  );
}

const book = (pageCount: number) =>
  Array.from({ length: pageCount }, (_, i) => prose(numberedWords(250, `p${i + 1}w`)));

test("a 67 MB book starts a Project, and another file can be added to it", async () => {
  const large = makePdf(book(3), { padding: 67_000_000 });

  await chooseFile(page, "Large_book.pdf", large);
  await waitForText(page, "3 pages, 1 Chapter");
  expect(await page.$eval("h1", (title) => title.innerText)).toBe("Large book");

  await page.locator("::-p-aria([role='link'][name='Add a Source'])").click();
  await chooseFile(page, "Damaged.pdf", large.subarray(0, 60));
  await waitForText(page, "This file is damaged.");
  expect(await listed()).toEqual(["Large book: 3 pp.", "Damaged: can't be read"]);
});

test("a file that isn't a PDF is refused before it is sent", async () => {
  await chooseFile(page, "Notes.pdf", Buffer.from("Only some notes."));

  await waitForText(page, "This isn't a PDF.");
  expect(page.url()).toBe(`${APP_URL}/new`);
});

test("reading carries on by itself after Convex is stopped partway", async () => {
  await chooseFile(page, "Long.pdf", makePdf(book(2000)));
  await waitForText(page, " of 2000 pages");

  composeOn(SHARED, ["kill", "convex"]);
  try {
    expect(await listed()).toEqual(["Long: reading…"]);
  } finally {
    // The tests after this one need it too.
    composeOn(SHARED, ["start", "convex"]);
  }

  await waitForText(page, "2000 pages, 50 Chapters", 60_000);
  expect(await listed()).toEqual(["Long: 2000 pp."]);
}, 90_000);

test("a scan is read by OCR while its book is open, and its language can be changed until a Chapter is started", async () => {
  await chooseFile(page, "Scan.pdf", await makeScan(groupPages(40)));
  const source = page.url();
  await waitForText(page, "This is a scan, so the app is reading the pictures of its pages, in English.", 20_000);
  await waitForText(page, "of 40 pages");
  await page.locator("::-p-aria([role='button'][name='Read'])").click();
  await page.waitForSelector("aside canvas");
  await page.goto(source);
  await waitForText(page, "40 pages, 1 Chapter. A scan, read in English", 60_000);

  await page.locator("::-p-aria([role='button'][name='Read it in another language…'])").click();
  await page.locator("::-p-aria([role='button'][name='Remove English'])").click();
  const confirm = "::-p-aria([role='button'][name='Read it again'])";
  expect(await page.$eval(confirm, (button) => (button as HTMLButtonElement).disabled)).toBe(true);
  await page.locator("select[aria-label='Add a language']").fill("eng");
  await page.locator(confirm).click();
  await waitForText(page, "This is a scan, so the app is reading", 20_000);
  await waitForText(page, "40 pages, 1 Chapter. A scan, read in English", 60_000);
}, 150_000);
