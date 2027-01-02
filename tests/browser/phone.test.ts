import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createProject, latestReply, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser("light", "phone");
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  await createProject(page, "Algebra");
  return () => context.close();
});

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
/** As the phone's own button does. */
const goBack = () => page.evaluate(() => history.back());
const isOpen = (selector: string) => page.evaluate((selector) => document.querySelector(selector) !== null, selector);
const PANEL = "aside[aria-label='Book and concepts']";
const MENU = "[role=dialog]";
const CONFIRMATION = "[role=alertdialog]";

async function startThread(text: string, reply: string) {
  await sendMessage(page, text, [reply]);
  await expect.poll(() => latestReply(page), { timeout: 5000 }).toBe(reply.trim());
  // It is finished, so nothing more comes under it.
  await waitForText(page, "Something's wrong with this reply");
}

/** What scrolls the open Thread. Its end is at 0. */
const threadScroller = () =>
  page.evaluateHandle(() => {
    let element = document.querySelector("ol[aria-label='Messages']")!;
    while (getComputedStyle(element).overflowY !== "auto") element = element.parentElement!;
    return element;
  });
const placeInThread = async () => (await threadScroller()).evaluate((scroller) => scroller.scrollTop);

test("Back closes the panel at the same place in the Thread, and only then leaves the Thread", async () => {
  const before = page.url();
  await startThread("Groups", Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n\n"));
  const thread = page.url();
  await (await threadScroller()).evaluate((scroller) => void (scroller.scrollTop = -500));

  await press("button", "Open the book and concepts");
  await press("tab", "Concepts");
  await goBack();
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  expect(page.url()).toBe(thread);
  expect(await placeInThread()).toBe(-500);

  // Closed by its own button, it leaves nothing for Back to close.
  await press("button", "Open the book and concepts");
  await press("button", "Close the panel");
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  expect(await placeInThread()).toBe(-500);
  await expect.poll(() => page.evaluate(() => (history.state as { layer?: number }).layer)).toBeUndefined();
  await goBack();
  await expect.poll(() => page.url()).toBe(before);
});

test("the menu closes with Back, and a link in it takes one Back to return from", async () => {
  await startThread("Groups", "About groups.");
  const thread = page.url();

  await press("button", "Open the menu");
  await goBack();
  await expect.poll(() => isOpen(MENU)).toBe(false);
  expect(page.url()).toBe(thread);

  await press("button", "Open the menu");
  await press("link", "Project settings");
  await waitForText(page, "Delete this project");
  await expect.poll(() => isOpen(MENU)).toBe(false);
  await goBack();
  await expect.poll(() => latestReply(page)).toBe("About groups.");
  expect(page.url()).toBe(thread);
  expect(await isOpen(MENU)).toBe(false);
});

test("the book opened from a Source's page shows over the last Thread, which Back uncovers", async () => {
  await startThread("Groups", "About groups.");
  const thread = page.url();
  await press("button", "Open the menu");
  await page.locator(`${MENU} a[href*='/sources/']:not([href$='/new'])`).click();
  await press("button", "Read");
  await expect.poll(() => isOpen(PANEL)).toBe(true);

  await goBack();
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  expect(page.url()).toBe(thread);
});

test("a confirmation comes up from the bottom, and Back closes it before the menu under it", async () => {
  await startThread("Groups", "About groups.");
  const project = page.url().replace(/\/threads\/.*/, "");
  const ask = async () => {
    await press("button", "Rename or delete Groups");
    await press("menuitem", "Delete…");
    await page.locator(CONFIRMATION).wait();
  };
  await press("button", "Open the menu");
  await ask();
  const places = await page.evaluate((confirmation) => {
    const dialog = document.querySelector(confirmation)!;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const buttons = [...dialog.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
    const text = [...dialog.querySelectorAll("p")].map((line) => line.getBoundingClientRect().bottom);
    return {
      sides: [left, right],
      fits: top >= 0,
      toBottom: innerHeight - bottom,
      reachable: buttons.length === 2 && buttons.every(({ bottom, height }) => bottom <= innerHeight && height >= 44),
      readable: buttons.every(({ top }) => top >= Math.max(...text)),
    };
  }, CONFIRMATION);
  expect(places).toEqual({ sides: [0, 390], fits: true, toBottom: 0, reachable: true, readable: true });

  await goBack();
  await expect.poll(() => isOpen(CONFIRMATION)).toBe(false);
  expect(await isOpen(MENU)).toBe(true);
  await goBack();
  await expect.poll(() => isOpen(MENU)).toBe(false);

  // The open Thread goes with everything that was open over it.
  await press("button", "Open the menu");
  await ask();
  await press("button", "Delete thread");
  await waitForText(page, "Write a message to start a thread.");
  expect(page.url()).toBe(project);
  expect(await isOpen(MENU)).toBe(false);
});

test("a Chapter started in the panel shows its Thread, and one Back returns", async () => {
  await startThread("Groups", "About groups.");
  const thread = page.url();
  await press("button", "Open the book and concepts");
  await press("tab", "Concepts");
  await press("button", "Start Algebra");
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  await page.waitForFunction((thread) => location.href !== thread, {}, thread);
  const chapter = page.url();

  // It is open now, so this only uncovers it.
  await press("button", "Open the book and concepts");
  await press("link", "Open the thread on Algebra");
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  expect(page.url()).toBe(chapter);

  await goBack();
  await expect.poll(() => latestReply(page)).toBe("About groups.");
  expect(page.url()).toBe(thread);
  expect(await isOpen(PANEL)).toBe(false);
});

test("Back closes a panel that covers the Thread only since the phone was turned", async () => {
  await startThread("Groups", "About groups.");
  const thread = page.url();
  const phone = page.viewport()!;
  await page.setViewport({ ...phone, width: 844, height: 390 });
  await press("button", "Open the book and concepts");
  await page.setViewport(phone);
  await expect.poll(() => page.evaluate(() => (history.state as { layer?: number }).layer)).toBeDefined();

  await goBack();
  await expect.poll(() => isOpen(PANEL)).toBe(false);
  expect(page.url()).toBe(thread);
});

test("deleting the Project from its confirmation opens the first page", async () => {
  await press("button", "Open the menu");
  await press("link", "Project settings");
  // It comes in above the button, and would push it away while the press scrolls there.
  await waitForText(page, "Reading pages");
  await press("button", "Delete project…");
  await press("button", "Delete project");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await page.waitForSelector("main h1");
});

test("the message box leaves the keyboard down, and Enter starts a new line", async () => {
  await startThread("Groups", "About groups.");
  await page.reload();
  const box = await page.locator("textarea").waitHandle();
  await expect.poll(() => latestReply(page)).toBe("About groups.");
  expect(await box.evaluate((box) => document.activeElement === box)).toBe(false);
  expect(await box.evaluate((box) => box.placeholder)).toBe("Write a message.");

  await box.focus();
  await page.keyboard.type("One");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Two");
  expect(await box.evaluate((box) => box.value)).toBe("One\nTwo");

  // Some browsers make the page lower for the keyboard. The others only say how much of it can be seen.
  const sendIsAt = () => page.$eval("form button[type=submit]", (button) => button.getBoundingClientRect().bottom);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, "height", { value: 420, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(sendIsAt).toBeLessThanOrEqual(420);
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, "height");
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(sendIsAt).toBeGreaterThan(420);

  await press("button", "Send");
  await expect.poll(() => box.evaluate((box) => box.value)).toBe("");
});

test.each([390, 360])("nothing makes a Thread scroll sideways at %i px, and a wide formula scrolls inside itself", async (width) => {
  await page.setViewport({ ...page.viewport()!, width });
  const wide = `\\frac{${Array.from({ length: 40 }, (_, i) => `x_{${i}}`).join("+")}}{2}`;
  await startThread("Wide", `Inline $${wide}$ here.\n\n- In a list $${wide}$\n\n\`\`\`\n${"code ".repeat(40)}\n\`\`\`\n\n${"w".repeat(120)}\n\nEnd.`).catch(
    // What a formula reads as differs. That it has all come is enough.
    () => waitForText(page, "End."),
  );

  const { scrollers, pageWidth } = await page.evaluate(() => {
    const isWide = (element: Element) => element.scrollWidth > element.clientWidth + 1;
    const reply = document.querySelector("li[aria-label='Tutor'] .markdown")!;
    const around: Element[] = [];
    for (let element: Element | null = reply; element; element = element.parentElement) around.push(element);
    return {
      scrollers: [...reply.children].filter(isWide).map(({ tagName }) => tagName),
      pageWidth: around.filter(isWide).map(({ tagName, className }) => `${tagName} ${className}`),
    };
  });
  expect(pageWidth).toEqual([]);
  expect(scrollers).toEqual(["P", "UL", "PRE"]);
});
