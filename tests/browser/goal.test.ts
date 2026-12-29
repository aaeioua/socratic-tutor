import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { makePdf, prose } from "../pdf";
import { APP_URL, chooseFile, latestReply, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  return () => context.close();
});

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const write = async (name: string, text: string) => {
  const box = await page.locator(`::-p-aria([role='textbox'][name='${name}'])`).waitHandle();
  await box.click({ count: 3 });
  await page.keyboard.type(text);
};

test("a goal opens a Thread that can be written in while its map is drafted, and a Source joins that map later", async () => {
  await page.goto(`${APP_URL}/new`);
  await write("What do you want to learn?", "Knots, from the start.");
  await press("button", "Start from this");
  await waitForText(page, "Drafting a Concept Map for your goal");
  await sendMessage(page, "What is a knot?", ["A closed curve."]);
  await expect.poll(() => latestReply(page), { timeout: 5000 }).toBe("A closed curve.");
  await waitForText(page, "3 Concepts for your goal are on your map.");
  await press("button", "See them");
  await waitForText(page, "Second idea of Knots");

  await press("link", "Add a Source");
  // The Thread has a box for photos, which isn't the one for a Source.
  await page.waitForFunction(() => location.pathname.endsWith("/sources/new"));
  await chooseFile(page, "Knot book.pdf", makePdf([prose(["A", "knot", "is", "a", "closed", "curve."]), prose(["Two", "knots", "can", "be", "added."])]));
  await press("button", "Start Knot book");
  await waitForText(page, "1 already on your map, 1 new.", 20_000);
});

test("a goal that no map can be made of is asked for again, in the same Thread", async () => {
  await page.goto(`${APP_URL}/new`);
  await write("What do you want to learn?", "nothing much");
  await press("button", "Start from this");
  await waitForText(page, "This names nothing that can be learned.");
  const address = page.url();
  await write("What do you want to learn?", "Clouds");
  await press("button", "Draft a map for this");
  await waitForText(page, "3 Concepts for your goal are on your map.");
  expect(page.url()).toBe(address);
});
