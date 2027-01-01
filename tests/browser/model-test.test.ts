import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { createProject, openBrowser, waitForText } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser("light", "phone");
  page = await browser.newPage();
});
afterAll(() => browser.close());

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();

// Both browsers are the same Learner, who can have one test under way at a time.
test.skipIf(inject("browser") === "firefox")("the Learner chooses a model for a Project on a phone, hears that it failed its first answer, and tests it", async () => {
  await createProject(page, "To test a model in");
  await press("button", "Open the menu");
  await press("link", "Project settings");
  const box = await page.locator("::-p-aria([role='combobox'][name='Model for tutoring'])").waitHandle();
  await box.select("text-only");
  await waitForText(page, "This uses 12 requests.");
  await waitForText(page, "It took the answer for right.");

  await press("button", "Test this model");
  await waitForText(page, "2 of 12 answers judged");
  await press("button", "Stop the test");
  await waitForText(page, "You stopped this test after");

  await press("button", "Test this model");
  await waitForText(page, "It took 8 wrong answers for right", 30_000);
  const mistakes = "section[aria-label^='Test of text-only'] details";
  expect(await page.$$eval(mistakes, (all) => all.length)).toBe(8);
  await page.locator(`${mistakes} summary`).click();
  await waitForText(page, "What the model said");
  // Each formula has a hidden copy for those who can't see it.
  const wide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1 && !one.matches(".katex-mathml")).length);
  expect(wide).toBe(0);
}, 60_000);
