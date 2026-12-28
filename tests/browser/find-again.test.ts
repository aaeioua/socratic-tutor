import type { Browser, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

const button = (name: string) => `::-p-aria([role='button'][name="${name}"])`;
const item = (page: Page, name: string) => page.locator(`[role='menuitem']::-p-text(${name})`);
const PANEL = "aside[aria-label='Book and Concepts']";

let browser: Browser;
afterEach(() => browser.close());

test.each(["computer", "phone"] as const)("on a %s, a Chapter's Concepts are found again after a question, and then it says what changed", async (device) => {
  browser = await openBrowser("light", device);
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${APP_URL}/new`);
  const pages = Array.from({ length: 3 }, (_, i) => prose(numberedWords(40, `p${i + 1}w`)));
  await chooseFile(page, "Algebra.pdf", makePdf(pages));
  await waitForText(page, "3 pages, 1 Chapter");
  const address = page.url();
  await page.locator(button("Start Algebra")).click();
  await waitForText(page, "3 new Concepts are on your map.");

  await page.goto(address);
  await page.locator(button("More for Algebra")).click();
  await item(page, "Find its Concepts again…").click();
  await waitForText(page, "The other 3 go if they aren't found again");
  await page.locator(button("Find them again")).click();
  await waitForText(page, "Until then, your map stays as it is.");
  // It is still there after the page is loaded again.
  await page.reload();
  await waitForText(page, "Finding its Concepts again…");
  // The first page is about the first Concept, and the two others are new.
  await waitForText(page, "2 new, 1 stayed and 2 went.", 30_000);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.locator(button("OK")).click();
  await page.waitForFunction(() => !document.body.innerText.includes("1 stayed"));
  await page.locator(button("More for Algebra")).click();
  await item(page, "Find its Concepts again…").click();
  await page.locator(button("Find them again")).click();
  await waitForText(page, "2 new, 1 stayed and 2 went.", 30_000);
  await page.locator(button("See them")).click();
  await page.waitForSelector(PANEL);
  await waitForText(page, "Idea on page 1");
}, 90_000);
