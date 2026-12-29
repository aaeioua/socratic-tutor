import type { Browser, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;
const PANEL = "aside[aria-label='Book and concepts']";
const BETTER = "which the stronger model has read";

let browser: Browser;
afterEach(() => browser.close());

/** A book of three pages with a started Chapter. The usual model can't read the second page. */
async function open(device: "computer" | "phone"): Promise<Page> {
  browser = await openBrowser("light", device);
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${APP_URL}/new`);
  const pages = Array.from({ length: 3 }, (_, i) => [
    ...prose(numberedWords(40, `p${i + 1}w`)),
    { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 },
  ]);
  await chooseFile(page, "Algebra.pdf", makePdf(pages, { widths: { 1: 1000 } }));
  await waitForText(page, "3 pages, 1 chapter");
  const address = page.url();
  await page.locator(button("Start Algebra")).click();
  await page.waitForFunction(() => location.pathname.includes("/threads/"));
  await page.goto(address);
  await waitForText(page, "Pages that may have errors", 30_000);
  return page;
}

const choose = (page: Page, model: string) => page.locator(`[role='menuitem'] ::-p-text(With ${model})`).click();
async function openAgain(page: Page) {
  await page.locator(button("More for Algebra")).click();
  await page.locator("[role='menuitem']::-p-text(Read its pages again…)").click();
}
const hasNo = (page: Page, text: string) =>
  page.waitForFunction((text) => !document.body.innerText.includes(text), { timeout: 30_000 }, text);

test("a page that may have errors is read again from the Source's page, and then the whole Chapter", async () => {
  const page = await open("computer");
  await page.locator(button("Read p. 2 again")).click();
  await choose(page, "Haiku");
  await waitForText(page, "Read again, but not well.", 30_000);
  await page.locator(button("Read p. 2 again")).click();
  await choose(page, "Sonnet");
  await hasNo(page, "Pages that may have errors");

  await openAgain(page);
  await waitForText(page, "This reads 3 pages");
  await page.locator(button("Cancel")).click();
  await hasNo(page, "This reads 3 pages");
  await openAgain(page);
  await waitForText(page, "This reads 3 pages");
  await page.locator(button("Read again")).click();
  await waitForText(page, "Reading pages again…");
  await hasNo(page, "Reading pages again…");
  // The usual model can't read the second page, which keeps the better text and gets no mark.
  expect(await page.$eval("main", (main) => main.innerText)).not.toContain("Pages that may have errors");
}, 90_000);

test("on a phone, the page that is open is read again, from its text and from the original", async () => {
  const page = await open("phone");
  await page.locator(button("p. 2")).click();
  await waitForText(page, "so this text may have errors");
  await page.locator(button("Read it again")).click();
  await choose(page, "Sonnet");
  await waitForText(page, BETTER, 30_000);
  expect(await page.$eval(PANEL, (panel) => panel.innerText)).not.toContain("may have errors");

  await page.locator(button("Original")).click();
  await page.locator(button("Read it again")).click();
  await choose(page, "Haiku");
  await waitForText(page, "but not well, so its old text stays", 30_000);
  await page.locator(button("Text")).click();
  await waitForText(page, BETTER);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}, 90_000);
