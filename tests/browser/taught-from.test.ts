import type { Page } from "puppeteer-core";
import { expect, onTestFinished, test } from "vitest";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;

async function addBook(page: Page, name: string) {
  const pages = Array.from({ length: 10 }, (_, i) => prose(numberedWords(250, `${name}${i + 1}w`)));
  const titles = ["Preface", "Groups", "Rings", "Answers", "Index"];
  const outline = titles.map((title, i) => ({ level: 1, title, page: 2 * i }));
  await chooseFile(page, `${name}.pdf`, makePdf(pages, { outline }));
  await waitForText(page, "10 pages, 2 chapters");
}

test("the Learner chooses which of two books a Concept is taught from", async () => {
  const browser = await openBrowser();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  await addBook(page, "Algebra");
  await page.locator(button("Start Groups")).click();
  await waitForText(page, "2 new concepts are on your map.");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Idea on page 3")).click();
  await waitForText(page, "Taught in");
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("Taught from");

  await page.locator("::-p-aria([role='link'][name='Add a source'])").click();
  // The Thread's page has a place for photos.
  await page.waitForSelector(button("Choose a file"));
  await addBook(page, "Second");
  await page.locator(button("Start Rings")).click();
  await waitForText(page, "1 already on your map, 1 new.");
  await waitForText(page, "Until you choose, this is the book whose chapter you started last.");
  await page.waitForSelector(button("Keep this book: Second"));
  await page.locator(button("Use this book: Algebra")).click();
  await waitForText(page, "You chose this.");
  await page.waitForSelector(button("Use this book: Second"));
  expect(await page.$(button("Keep this book: Algebra"))).toBeNull();
});
