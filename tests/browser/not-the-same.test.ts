import type { Page } from "puppeteer-core";
import { expect, onTestFinished, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

const PANEL = "aside[aria-label='Book and concepts']";
const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;
const panel = (page: Page) => page.$eval(PANEL, (aside) => aside.innerText);

test("a match that isn't the same becomes a Concept of its own from the Chapter's list, and is undone", async () => {
  const browser = await openBrowser();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  const pages = Array.from({ length: 10 }, (_, i) => prose(numberedWords(250, `p${i + 1}w`)));
  const titles = ["Preface", "Groups", "Rings", "Answers", "Index"];
  const outline = titles.map((title, i) => ({ level: 1, title, page: 2 * i }));
  await chooseFile(page, "Algebra.pdf", makePdf(pages, { outline }));
  await waitForText(page, "10 pages, 2 chapters");
  await page.locator(button("Start Groups")).click();
  await waitForText(page, "2 new concepts are on your map.");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Start Rings")).click();
  await waitForText(page, "1 already on your map, 1 new.");

  await page.locator(button("See them")).click();
  await page.locator(button("Not the same: Idea on page 3")).click();
  // It still shows in the Concept's details.
  await page.locator(button("Idea on page 3")).click();
  await waitForText(page, "Writing this chapter's own version");
  await waitForText(page, "2 new concepts are on your map.");
  await waitForText(page, "“Another idea on page 5” is a concept of its own now.");
  expect(await page.$(button("Not the same: Rings"))).toBeNull();
  await page.locator(button("Rings")).click();
  await waitForText(page, "Another idea on page 5");
  expect(await panel(page)).not.toContain("Already on your map");

  await page.locator(button("All concepts")).click();
  await page.locator(button("Idea on page 3")).click();
  await page.locator(button("Edit this concept")).click();
  await page.locator(button("Undo")).click();
  await waitForText(page, "1 already on your map, 1 new.");
  await page.locator(button("Idea on page 3")).click();
  await page.waitForSelector(button("Not the same: Rings"));
});
