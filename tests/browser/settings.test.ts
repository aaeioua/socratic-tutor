import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../fakeModel";
import { APP_URL, createProject, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  await createProject(page, "To rename or delete");
  return () => context.close();
});

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const switcher = () => page.$eval("nav button", (button) => button.innerText);

test("a new name shows at once, and Undo brings the old one back", async () => {
  await press("link", "Project settings");
  const box = await page.locator("#project-name").waitHandle();
  await box.click({ count: 3 });
  await page.keyboard.type("Group theory");
  await page.keyboard.press("Enter");

  await expect.poll(switcher).toBe("Group theory");
  await press("button", "Undo");
  await expect.poll(switcher).toBe("To rename or delete");
});

test("a Project is deleted while a reply is being written, also for another tab that shows it", async () => {
  await sendMessage(page, "Teach me about groups", ["A group ", 1000, ...Array.from({ length: 400 }, () => [50, "more "]).flat()]);
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("more more"), 5000);
  const address = page.url();
  const [project] = /\/projects\/[^/]+/.exec(address)!;
  const other = await page.browserContext().newPage();
  const problems: unknown[] = [];
  for (const tab of [page, other]) tab.on("pageerror", (error) => problems.push(error));
  await other.goto(address);
  await waitForText(other, "A group");
  await page.bringToFront();

  await press("link", "Project settings");
  // It comes in above the button, and would push it away while the press scrolls there.
  await waitForText(page, "Reading pages");
  await press("button", "Delete project…");
  await waitForText(page, "This deletes 1 thread, 1 source, 0 concepts and 0 results");
  await press("button", "Delete project");

  for (const tab of [page, other]) {
    await vi.waitFor(() => expect(tab.url()).toBe(`${APP_URL}/`), 5000);
    await tab.waitForFunction((link) => !document.querySelector(`a[href='${link}']`), {}, project);
  }
  await page.goto(address);
  await waitForText(page, "There is no project at this address.");
  expect(problems).toEqual([]);
});

test("Instructions are saved while the Learner writes, and when they leave at once", async () => {
  const boxes = () => page.$$eval("main textarea", (all) => all.map((box) => box.value));
  await press("link", "Instructions");
  await waitForText(page, "Saved as you write.");
  await page.locator("textarea").click();
  await page.keyboard.type("Write in Dutch. ");
  await waitForText(page, "Saved. It holds from your next message, in every thread of this project.");
  // What was saved doesn't take the space at the end away, or the cursor.
  await page.keyboard.type("Keep it short.");
  await press("link", "New thread");
  await page.locator("::-p-aria([role='textbox'][name='Your message'])").wait();

  await press("link", "Instructions");
  await expect.poll(boxes).toEqual(["Write in Dutch. Keep it short.", ""]);
  await page.reload();
  await expect.poll(boxes, { timeout: 5000 }).toEqual(["Write in Dutch. Keep it short.", ""]);

  // One that is refused is still there after a look at the other tab.
  await page.$eval("textarea", (box) => box.select());
  // As if pasted. React doesn't hear of a text that Puppeteer fills in at once.
  await page.evaluate((pasted) => document.execCommand("insertText", false, pasted), "x".repeat(10_001));
  await waitForText(page, "This isn't saved. It has 10,001 characters");
  await press("tab", "Every project");
  await press("tab", "To rename or delete");
  await waitForText(page, "This isn't saved.");
  expect((await boxes())[0]).toHaveLength(10_001);
});

test("a Project's settings follow those for every Project until they are changed, and can again", async () => {
  /** What the three show, on the tab that is open. */
  const chosen = () =>
    page.$$eval("main select", (all) => all.filter((one) => one.checkVisibility()).map((one) => one.selectedOptions[0]!.text));
  const pick = async (title: string, value: string) => {
    const box = await page.locator(`::-p-aria([role='combobox'][name='${title}'])`).waitHandle();
    await box.select(value);
  };
  // Both browsers share the install, so those for every Project stay as they are.
  const followed = ["Same as every project: after 3 failed replies", "Same as every project: on", "Same as every project: you"];
  await press("link", "Instructions");
  await expect.poll(chosen).toEqual(followed);

  await pick("Explain in full", "asked");
  await pick("Who leads a new thread", "tutor");
  const own = ["Only when I ask", followed[1], "The tutor"];
  await expect.poll(chosen).toEqual(own);
  await press("tab", "Every project");
  await expect.poll(chosen).toEqual(["After 3 failed replies", "On", "You"]);

  await press("link", "New thread");
  await sendMessage(page, "Hi", ["Hello."]);
  const leader = () => page.$eval("[role='radiogroup'][aria-label='Who leads'] label:has(:checked)", (label) => label.innerText);
  await vi.waitFor(async () => expect(await leader()).toBe("Tutor leads"), 5000);

  await press("link", "Instructions");
  await expect.poll(chosen).toEqual(own);
  await pick("Explain in full", "same");
  await expect.poll(chosen).toEqual([followed[0], followed[1], "The tutor"]);
});

test("Settings shows how tutoring is going, over every Project", async () => {
  /** The figure under "Questions ended with Just tell me". Other tests may have added to it. */
  const told = async () => {
    await press("link", "Settings");
    await press("tab", "How it's going");
    await waitForText(page, "Results withdrawn");
    const [, count, of] = /“Just tell me”\s+(?:(\d+) of (\d+)|Nothing to count yet)/.exec(await page.$eval("main", (main) => main.innerText))!;
    return [Number(count ?? 0), Number(of ?? 0)] as const;
  };
  const [count, of] = await told();
  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
  await page.goto(APP_URL);
  await press("link", "Abstract Algebra (sample)");
  await waitForText(page, "9 new concepts are on your map.");
  await sendMessage(page, "Hi", [judged("other"), "What is a coset?", asks(1, "What is a left coset?")]);
  await press("button", "Just tell me");
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Go on."), 5000);
  await waitForText(page, "Not counted: ");

  expect(await told()).toEqual([count + 1, of + 1]);
  expect(await page.$$eval("button[role='tab']", (tabs) => tabs.map(({ innerText }) => innerText))).toEqual(["Models", "Spending", "Backups", "How it's going", "On your phone", "Version"]);
});

test("Settings opens with each job's model and effort, which can be changed, and fits a phone", async () => {
  /** What each of the boxes shows, by its name. */
  const chosen = () =>
    page.$$eval("main select", (all) => {
      const shown: Record<string, string> = {};
      for (const one of all) shown[one.getAttribute("aria-label")!] = one.selectedOptions[0]!.text;
      return shown;
    });
  const pick = async (name: string, value: string) => {
    const box = await page.locator(`::-p-aria([role='combobox'][name='${name}'])`).waitHandle();
    await box.select(value);
  };
  const atStart = {
    "Model for tutoring": "Sonnet 5.6",
    "Effort for tutoring": "Low",
    "Model for building the concept map": "Sonnet 5.6",
    "Effort for building the concept map": "Low",
    "Model for reading pages": "Haiku 5.5",
    "Effort for reading pages": "High",
  };
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(`${APP_URL}/settings`);
  await expect.poll(chosen).toEqual(atStart);
  const wide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
  expect(wide).toBe(0);

  // Of the three, no other test goes by this one.
  await pick("Effort for building the concept map", "max");
  await pick("Model for building the concept map", "only-medium");
  await expect.poll(chosen).toMatchObject({ "Model for building the concept map": "only-medium", "Effort for building the concept map": "The model's own" });
  await page.reload();
  await expect.poll(chosen).toMatchObject({ "Model for building the concept map": "only-medium", "Effort for building the concept map": "The model's own" });
  await pick("Model for building the concept map", "claude-sonnet-5-6");
  await expect.poll(chosen).toEqual(atStart);
  await page.reload();
  await expect.poll(chosen).toEqual(atStart);
});

test("a Project can have its own model for a job, follows the others again with one press, and fits a phone", async () => {
  const shown = (tab = page) => tab.$$eval("main select", (all) => all.map((one) => one.selectedOptions[0]!.text));
  const pick = async (name: string, value: string) => {
    const box = await page.locator(`::-p-aria([role='combobox'][name='${name}'])`).waitHandle();
    await box.select(value);
  };
  const same = "Same as every project: ";
  await press("link", "Project settings");
  await page.setViewport({ width: 390, height: 844 });
  await vi.waitFor(async () => expect((await shown()).slice(4)).toEqual([`${same}Haiku 5.5`, "High"]), 5000);

  await pick("Model for reading pages", "claude-opus-5-6");
  await waitForText(page, "Only for this project.");
  await pick("Effort for reading pages", "max");
  await expect.poll(async () => (await shown()).slice(4)).toEqual(["Opus 5.6", "Max"]);
  const wide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
  expect(wide).toBe(0);
  // It is saved, so another tab has it too. A reload could come before that, and the browser would ask first.
  const other = await page.browserContext().newPage();
  await other.goto(page.url());
  await vi.waitFor(async () => expect((await shown(other)).slice(4)).toEqual(["Opus 5.6", "Max"]), 5000);
  await page.bringToFront();

  await press("button", "Use the same as every project for reading pages");
  await expect.poll(async () => (await shown()).slice(4)).toEqual([`${same}Haiku 5.5`, "High"]);
});
