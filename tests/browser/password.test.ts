import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { APP_URL, createProject, openBrowser, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

const PASSWORD = "a $b # c";
const FIELD = "input[type=password]";
const OPEN = "::-p-aria([role='button'][name='Open'])";

let browser: Browser;
let page: Page;

/** Starts the shared copy again with this password, or without one, and waits until it is open. */
async function startWith(password: string) {
  composeOn({ ...SHARED, password }, ["up", "-d", "--force-recreate"]);
  const isOpen = async () => expect((await fetch(APP_URL)).status).toBe(password ? 401 : 200);
  await vi.waitFor(isOpen, { timeout: 120_000, interval: 500 });
}

beforeAll(async () => {
  await startWith(PASSWORD);
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
}, 150_000);
afterAll(async () => {
  await browser.close();
  await startWith("");
}, 150_000);

async function give(password: string) {
  await page.locator(FIELD).fill(password);
  await page.locator(OPEN).click();
}

test("the password opens the app, and a page that is open when the password changes goes back to asking", async () => {
  const answer = await page.goto(`${APP_URL}/settings`);
  expect(answer?.headers()["content-security-policy"]).toContain("default-src 'none'");
  expect(await page.$eval("h1", (heading) => heading.textContent)).toBe("Socratic Tutor");

  await give("wrong");
  await waitForText(page, "That isn't the password. It's in the .env file beside compose.yaml.");
  await give(PASSWORD);
  await waitForText(page, "Results withdrawn");
  expect(new URL(page.url()).pathname).toBe("/settings");

  // The whole device is signed in, also for an upload, a file and the live connection.
  await page.close();
  page = await browser.newPage();
  await createProject(page, "Behind a password");
  const { pathname } = new URL(page.url());

  await startWith("another");
  await page.waitForSelector(FIELD, { timeout: 30_000 });
  expect(new URL(page.url()).pathname).toBe(pathname);
  // It asks for nothing any more.
  const asked: string[] = [];
  page.on("request", (request) => void asked.push(request.url()));
  await new Promise((resolve) => void setTimeout(resolve, 3000));
  expect(asked).toEqual([]);

  await give("another");
  await waitForText(page, "Behind a password");
}, 200_000);
