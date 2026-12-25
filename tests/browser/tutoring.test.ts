import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../fakeModel";
import { APP_URL, latestReply, openBrowser, sendMessage, waitForText } from "./app";
import { compose } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  compose("exec", "-T", "app", "load-sample");
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterAll(() => browser.close());

const JUST_TELL_ME = "::-p-aria([role='button'][name='Just tell me'])";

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
  const items = await page.$$eval("main ol li", (all) => all.map(({ innerText }) => innerText.trim()));
  expect(items.slice(-3)).toEqual(["The tutor leads from here", "Just tell me", "Go on."]);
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
