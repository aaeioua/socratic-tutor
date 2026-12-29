import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { asks, judged } from "../fakeModel";
import { APP_URL, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;
/** The address of this file's own sample. The other files' Projects are listed too, some with the same name and something to review. */
let project: string;

beforeAll(async () => {
  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterAll(() => browser.close());

const press = (name: string) => page.locator(`::-p-aria([role='button'][name='${name}'])`).click();
const panel = () => page.$eval("aside[aria-label='Book and concepts']", (aside) => aside.innerText);
/** This file's Project as a list of Projects shows it. */
const listed = (page: Page, list: string) => page.$eval(`${list} a[href='${project}']`, (link) => (link as HTMLElement).innerText);

test("a page left open shows that a Concept is Due once its day has come, by the Learner's own calendar", async () => {
  // It is always exactly a day later there than in Honolulu.
  await page.emulateTimezone("Pacific/Kiritimati");
  await page.goto(APP_URL);
  await page.locator("::-p-aria([role='link'][name='Abstract Algebra (sample)'])").click();
  await waitForText(page, "9 new concepts are on your map.");
  project = /^\/projects\/[^/]+/.exec(new URL(page.url()).pathname)![0];
  await press("Left and right cosets 0 of 3 parts passed");
  await press("I know this");
  await waitForText(page, "Next review: ");
  // Read as UTC, or a day on which this computer's clocks change would be 23 hours long.
  const dateShown = async () => Date.parse(`${/Next review: (.+)/.exec(await panel())![1]!} UTC`);
  const day = 24 * 60 * 60 * 1000;
  const there = await dateShown();

  await page.emulateTimezone("Pacific/Honolulu");
  // The open page finds this out by itself, and the date follows.
  await vi.waitFor(async () => expect(there - (await dateShown())).toBe(day), 15_000);

  // A page on another device moves the dates to its own time zone, until the Learner comes back to this one.
  const other = await browser.newPage();
  await other.emulateTimezone("Pacific/Kiritimati");
  await other.goto(APP_URL);
  await vi.waitFor(async () => expect(await dateShown()).toBe(there), 5000);
  await page.bringToFront();
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await vi.waitFor(async () => expect(there - (await dateShown())).toBe(day), 5000);
  await other.close();

  const letDaysPass = (days: number) =>
    page.evaluate((time) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + time;
    }, days * day);
  await letDaysPass(89);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  expect(await panel()).not.toContain("Due");
  await letDaysPass(1);
  await waitForText(page, "Due for review now", 15_000);
  expect(await panel()).toMatch(/Mastered\s+Due/);
  await press("All concepts");
  await waitForText(page, "Cosets partition the group");
  expect(await panel()).toMatch(/Left and right cosets\s+Mastered\s+Due/);
});

test("a Review begins from the line above the Thread, with the book closed and no choice of who leads", async () => {
  const text = () => page.$eval("body", (body) => body.innerText);
  await waitForText(page, "1 to review");
  expect(await text()).toContain("Tutor leads");
  await press("Start a review");
  await waitForText(page, "Review, question 1 of 1");
  await waitForText(page, "Go on.");
  expect(await page.$("aside[aria-label='Book and concepts']")).toBeNull();
  expect(await text()).not.toMatch(/Tutor leads|to review/);

  // The place is kept while the Learner is elsewhere.
  await page.locator("::-p-aria([role='link'][name='New thread'])").click();
  await waitForText(page, "1 to review");
  await press("Go on with your review");
  await waitForText(page, "Review, question 1 of 1");
});

test("past Reviews fold into one row, except the open one, and the list of Projects says what there is to review", async () => {
  const reviews = () => page.$$eval("ul[aria-label='Reviews'] a", (links) => links.map((link) => link.innerText));
  expect(await reviews()).toEqual([expect.stringMatching(/^Review, /)]);
  await page.locator("::-p-aria([role='link'][name='New thread'])").click();
  await waitForText(page, "1 to review");
  await vi.waitFor(async () => expect(await reviews()).toEqual([]));
  await press("Reviews");
  await vi.waitFor(async () => expect(await reviews()).toHaveLength(1));

  await press("Abstract Algebra (sample)");
  await vi.waitFor(async () => expect(await listed(page, "ul[aria-label='Projects']")).toMatch(/^Abstract Algebra \(sample\)\s+1 to review$/));
});

test("a Review goes on with five more, and the page of Projects follows what is left to review", async () => {
  const projects = await browser.newPage();
  await projects.emulateTimezone("Pacific/Honolulu");
  await projects.evaluateOnNewDocument((time) => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + time;
  }, 90 * 24 * 60 * 60 * 1000);
  await projects.goto(APP_URL);
  await vi.waitFor(async () => expect(await listed(projects, "main")).toMatch(/\s1 to review$/), 10_000);

  await page.bringToFront();
  await press("Go on with your review");
  await waitForText(page, "Review, question 1 of 1");
  await sendMessage(page, "Ready", [judged("other"), "What is 2+H?", asks(1, "What is 2+H?")]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("What is 2+H?"), 5000);
  await press("Just tell me");
  await waitForText(page, "Review, done");
  await press("Five more");
  await waitForText(page, "Review, question 2 of 2");
  expect(await page.$("::-p-aria([role='button'][name='Five more'])")).toBeNull();

  await press("Open the book and concepts");
  await page.locator("aside[aria-label='Book and concepts'] ::-p-text(Left and right cosets)").click();
  await press("I don't know this");
  await vi.waitFor(async () => expect(await listed(projects, "main")).toBe("Abstract Algebra (sample)"), 5000);
  await projects.close();
});
