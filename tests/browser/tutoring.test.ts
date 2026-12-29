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
const PANEL = "aside[aria-label='Book and concepts']";

test("the sample's tutor asks, and tells when it is asked to", async () => {
  await page.goto(APP_URL);
  await page.locator("::-p-aria([role='link'][name='Abstract Algebra (sample)'])").click();
  await waitForText(page, "9 new concepts are on your map.");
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
  await page.locator("::-p-aria([role='button'][name='Left and right cosets 1 of 3 parts passed'])").wait();

  await page.locator("::-p-text(Passed: )").click();

  await waitForText(page, "How this is worked out");
  const panel = () => page.$eval(PANEL, (aside) => aside.innerText);
  expect(await panel()).toContain("Learning");
  expect(await panel()).not.toMatch(/Estimate:|asked to be told/);
  for (const summary of await page.$$(`${PANEL} summary`)) await summary.click();
  expect(await panel()).toMatch(/because you asked to be told\.[^]*H itself\.[^]*Estimate: 58%/);
});

test("the last message can be edited, which replaces its reply and withdraws its result", async () => {
  const EDIT = "::-p-aria([role='button'][name='Edit'])";
  await sendMessage(page, "One more", [judged("other"), "Well?", asks(3, "What is $1+H$?")]);
  await page.locator(JUST_TELL_ME).wait();
  await sendMessage(page, "It is H.", [judged("wrong"), "Not so."]);
  await waitForText(page, "Missed: ");
  await page.locator(EDIT).wait();
  expect(await page.$$(EDIT)).toHaveLength(1);

  await page.locator(EDIT).click();
  await waitForText(page, "The tutor will reply again");
  const script = JSON.stringify([judged("right"), "Yes, that is it."]);
  const text = ["It is 1+H.", "```script", script, "```"].join("\n");
  const box = await page.locator("::-p-aria([role='textbox'][name='Edit your message'])").waitHandle();
  await box.focus();
  // As if pasted over it, because React doesn't notice the value that Puppeteer sets for a long text.
  await page.evaluate((pasted) => {
    document.execCommand("selectAll");
    document.execCommand("insertText", false, pasted);
  }, text);
  await page.locator("::-p-aria([role='button'][name='Replace'])").click();

  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Yes, that is it."), 5000);
  await page.locator(EDIT).wait();
  const items = await page.$$eval("main ol li", (all) => all.map(({ innerText }) => innerText.trim().split("\n")[0]));
  expect(items.slice(-3)).toEqual(["It is 1+H.", expect.stringMatching(/^Not counted: /), "Yes, that is it."]);
  expect(items).not.toContain("Not so.");
  const panel = () => page.$eval(PANEL, (aside) => aside.textContent);
  await vi.waitFor(async () => expect(await panel()).toContain("Withdrawn, because you edited this message."), 5000);
});

test("once a photo is said to be misread, the result it gave is withdrawn", async () => {
  const MISREAD = "::-p-aria([role='button'][name='Photo was misread'])";
  await sendMessage(page, "One more", [judged("other"), "And this?", asks(3, "What is $2+H$?")]);
  await page.locator(JUST_TELL_ME).wait();
  await page.$eval("main input[type=file][multiple]", async (input) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 400 });
    canvas.getContext("2d")!.fillRect(0, 0, 100, 100);
    const photo = await new Promise<Blob | null>((done) => {
      canvas.toBlob(done, "image/jpeg");
    });
    const chosen = new DataTransfer();
    chosen.items.add(new File([photo!], "work.jpg", { type: "image/jpeg" }));
    input.files = chosen.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.locator("::-p-aria([role='button'][name='Read the photo'])").click();
  await waitForText(page, "Check what was read.");
  await sendMessage(page, "It is H.", [judged("wrong"), "Not quite."]);
  await page.locator(MISREAD).wait();
  // The typed answers before it have none.
  expect(await page.$$(MISREAD)).toHaveLength(1);

  await page.locator(MISREAD).click();

  await waitForText(page, "Withdrawn: ");
  await vi.waitFor(async () => expect(await page.$(MISREAD)).toBeNull(), 5000);
  expect(await latestReply(page)).toBe("Not quite.");
  const panel = () => page.$eval(PANEL, (aside) => aside.textContent);
  await vi.waitFor(async () => expect(await panel()).toContain("Withdrawn, because you said that the photo was misread."), 5000);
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
    await waitForText(tab, "This thread is on it.");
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
  await press(page, "button", "Delete thread");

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
