import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../fakeModel";
import { APP_URL, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterAll(() => browser.close());

const JUST_TELL_ME = "::-p-aria([role='button'][name='Just tell me'])";
const PANEL = "aside[aria-label='Book and Concepts']";

test("the sample's tutor asks, and tells when it is asked to", async () => {
  await page.goto(APP_URL);
  await page.locator("::-p-aria([role='link'][name='Abstract Algebra (sample)'])").click();
  await waitForText(page, "9 new Concepts are on your map.");
  expect(await page.$(JUST_TELL_ME)).toBeNull();

  await sendMessage(page, "Hi", [judged("other"), "What is a coset?", asks(1, "What is a left coset?")]);
  await page.locator(JUST_TELL_ME).wait();
  expect(await latestReply(page)).toBe("What is a coset?");

  await page.locator("::-p-text(Tutor leads)").click();
  await waitForText(page, "The tutor leads from here");
  await page.locator(JUST_TELL_ME).click();

  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Go on."), 5000);
  await vi.waitFor(async () => expect(await page.$(JUST_TELL_ME)).toBeNull(), 5000);
  // The change of lead stays marked where it happened.
  // Without the action to report it, which is under a reply that has ended.
  const items = await page.$$eval("main ol li", (all) => all.map(({ innerText }) => innerText.trim().split("\n")[0]));
  const line = "Not counted: forming left and right cosets in multiplicative notation";
  expect(items.slice(-4)).toEqual(["The tutor leads from here", "Just tell me", line, "Go on."]);
});

test("the line under an answer opens the Concept, with the answers behind each Part", async () => {
  await sendMessage(page, "Another", [judged("other"), "And here?", asks(2, "What is $0+H$?")]);
  await page.locator(JUST_TELL_ME).wait();
  await sendMessage(page, "H itself.", [judged("right"), "Right."]);
  await waitForText(page, "Passed: forming left and right cosets in additive notation");
  await page.locator("::-p-aria([role='button'][name='Left and right cosets 1 of 3 Parts passed'])").wait();

  await page.locator("::-p-text(Passed: )").click();

  await waitForText(page, "How this is worked out");
  const panel = () => page.$eval(PANEL, (aside) => aside.innerText);
  expect(await panel()).toContain("Learning");
  expect(await panel()).not.toMatch(/Estimate:|asked to be told/);
  for (const summary of await page.$$(`${PANEL} summary`)) await summary.click();
  expect(await panel()).toMatch(/because you asked to be told\.[^]*H itself\.[^]*Estimate: 58%/);
});

test("the tutor looks in the book, and shows only the page number of what it cites", async () => {
  await sendMessage(
    page,
    "What is a normal subgroup?",
    [finds({ search: ["normal subgroup"] })],
    [1500, judged("asks_fact"), 'Its cosets agree [p. 99 "A subgroup H of a group G is normal"].'],
  );

  await waitForText(page, "Looking in your book…");
  // The words are on another page than the tutor said.
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Its cosets agree (p. 125)."), 10_000);
});
