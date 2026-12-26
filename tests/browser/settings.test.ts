import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { APP_URL, createProject, latestReply, openBrowser, sendMessage, waitForText } from "./app";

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
  await press("button", "Delete Project…");
  await waitForText(page, "This deletes 1 Thread, 1 Source, 0 Concepts and 0 results");
  await press("button", "Delete Project");

  for (const tab of [page, other]) {
    await vi.waitFor(() => expect(tab.url()).toBe(`${APP_URL}/`), 5000);
    await tab.waitForFunction((link) => !document.querySelector(`a[href='${link}']`), {}, project);
  }
  await page.goto(address);
  await waitForText(page, "There is no Project at this address.");
  expect(problems).toEqual([]);
});
