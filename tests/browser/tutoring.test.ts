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

test("a Thread is deleted while a reply is being written, also for another tab, and its results stay", async () => {
  const press = (tab: Page, role: string, name: string) => tab.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
  const address = page.url();
  const other = await browser.newPage();
  await other.goto(address);
  const problems: unknown[] = [];
  for (const tab of [page, other]) {
    tab.setDefaultTimeout(5000);
    tab.on("pageerror", (error) => problems.push(error));
    // Nothing can be clicked in a tab behind another.
    await tab.bringToFront();
    // Beside the Thread, the Concept's details ask for it too.
    await tab.locator("::-p-text(Passed: )").click();
    await waitForText(tab, "This Thread is on it.");
  }
  const [thread] = /\/projects\/.*/.exec(address)!;
  await page.bringToFront();
  const title = await page.$eval(`aside a[href='${thread}']`, (link) => (link as HTMLElement).innerText);
  await sendMessage(page, "More", [judged("other"), ...Array.from({ length: 400 }, () => [50, "and more "]).flat()]);
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("and more and more"), 5000);

  await press(page, "button", `Rename or delete ${title}`);
  await press(page, "menuitem", "Delete…");
  await waitForText(page, "Your results stay");
  await press(page, "button", "Cancel");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  await expect.poll(focused).toBe(`Rename or delete ${title}`);
  await page.keyboard.press("Enter");
  await press(page, "menuitem", "Delete…");
  await press(page, "button", "Delete Thread");

  for (const tab of [page, other]) {
    await tab.bringToFront();
    await vi.waitFor(() => expect(tab.url()).not.toBe(address), 5000);
    await tab.waitForFunction((link) => !document.querySelector(`a[href='${link}']`), {}, thread);
    await waitForText(tab, "Work on this");
    // Also if it is folded away.
    expect(await tab.$eval(PANEL, (aside) => aside.textContent)).toContain("H itself.");
  }
  expect(problems).toEqual([]);
});
