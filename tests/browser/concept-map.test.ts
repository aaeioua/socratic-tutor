import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { APP_URL, openBrowser, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

const PANEL = "aside[aria-label='Book and concepts']";
const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;
const MAP = "::-p-aria([role='radio'][name='Map'])";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterAll(() => browser.close());

const panel = () => page.$eval(PANEL, (aside) => aside.innerText);
/** Whether the Concept in focus is selected, and how far down the window it is. */
const inFocus = () =>
  page.evaluate(() => {
    const { ariaPressed, title } = document.activeElement as HTMLElement;
    return { ariaPressed, title, top: Math.round(document.activeElement!.getBoundingClientRect().top) };
  });

async function openConcepts() {
  await page.locator("::-p-aria([role='link'][name='Abstract Algebra (sample)'])").click();
  await waitForText(page, "9 new concepts are on your map.");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
}

test("the map opens, goes to a Concept with the keyboard and back to the same place, and is remembered", async () => {
  await page.goto(APP_URL);
  await openConcepts();
  await page.locator("label ::-p-text(Map)").click();
  await waitForText(page, "Being taught");

  const homomorphism = await page.waitForSelector(`${PANEL} button[title='Natural or canonical homomorphism']`);
  await homomorphism!.focus();
  await page.keyboard.press("Enter");
  await waitForText(page, "Needed first");
  // It needs the homomorphism too, by way of the kernel, and the factor group from an earlier Chapter, so all three have the mark.
  expect((await panel()).match(/Needed first/g)).toHaveLength(3);
  const before = await inFocus();
  expect(before).toMatchObject({ ariaPressed: "true", title: "Natural or canonical homomorphism" });

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await waitForText(page, "Leads to");
  expect(await panel()).toMatch(/Needs\s+Factor \(quotient\) groups\s+Not started\s+Group homomorphism\s+Not started\s+Kernel of a homomorphism/);
  await page.locator(button("I know this")).click();
  await waitForText(page, "Mastered on your own word.");
  await page.locator(button("All concepts")).click();
  await waitForText(page, "Being taught");
  expect(await inFocus()).toEqual(before);
  expect(await panel()).toMatch(/Natural or canonical homomorphism\s+Mastered/);

  // What it needs now moves it down a row, but not in the window.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.locator(button("Edit this concept")).click();
  await page.locator("::-p-aria([role='textbox'][name='Add a concept that it needs'])").fill("First Iso");
  await page.locator(button("First Isomorphism Theorem")).click();
  await waitForText(page, "Now needs “First Isomorphism Theorem”.");
  await page.locator(button("Natural or canonical homomorphism")).click();
  await page.locator(button("All concepts")).click();
  await waitForText(page, "Being taught");
  expect(await inFocus()).toEqual(before);

  await page.goto(APP_URL);
  await openConcepts();
  await waitForText(page, "Being taught");
});

test("at phone width there is only the list", async () => {
  await page.setViewport({ width: 390, height: 844 });
  await page.locator(button("Open the book and concepts")).click();
  await waitForText(page, "Third Isomorphism Theorem");
  expect(await panel()).not.toContain("Being taught");
  expect(await page.$(MAP)).toBeNull();
  // The browser still remembers the map.
  await page.setViewport({ width: 1400, height: 900 });
  await waitForText(page, "Being taught");
});
