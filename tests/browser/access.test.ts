import type { Browser, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import type { Access } from "../../convex/model";
import { ACCESS_FILE } from "../fakeModel";
import { APP_URL, openBrowser, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterEach(() => letAccessBe(null));
afterAll(() => browser.close());

/** What the app hears from now on when it asks how its sign-in stands. */
function letAccessBe(access: Access) {
  composeOn(SHARED, ["exec", "-T", "app", "sh", "-c", 'echo "$0" > "$1"', JSON.stringify(access), ACCESS_FILE]);
}

const text = () => page.evaluate(() => document.body.innerText);

test("a page left open warns that the sign-in ends, until it has ended or the Learner has signed in again", async () => {
  const command = "podman compose exec app claude-login";
  const ending = { endsAt: Date.UTC(2027, 0, 5, 23, 30), command };
  const warning = "Your Claude sign-in ends on";
  const ended = "The app isn't signed in to Claude.";
  // An hour goes by in under four seconds.
  await page.evaluateOnNewDocument(() => {
    const start = window.setInterval.bind(window);
    window.setInterval = ((run: () => void, every: number) => start(run, every / 1000)) as typeof window.setInterval;
  });
  await page.emulateTimezone("Asia/Tokyo");
  await page.goto(`${APP_URL}/settings`);
  await waitForText(page, "Building the concept map");
  expect(await text()).not.toContain(warning);

  letAccessBe(ending);
  await waitForText(page, warning);
  // Already the next day there.
  const line = await page.$eval("aside [role='status']", (status) => status.textContent);
  expect(line).toMatch(/Wednesday\D+6\D+0?8:30/);
  expect(line).toContain(command);

  letAccessBe({ problem: { message: ended, command } });
  await waitForText(page, ended);
  expect(await text()).not.toContain(warning);

  letAccessBe(ending);
  await waitForText(page, warning);
  expect(await text()).not.toContain(ended);
  letAccessBe(null);
  await page.waitForFunction((gone) => !document.body.innerText.includes(gone), {}, warning);
  expect(await text()).not.toContain(ended);
});

test("the warning gives way the moment the sign-in ends", async () => {
  const command = "podman compose exec app claude-login";
  const other = await browser.newPage();
  const endsAt = Date.now() + 8000;
  letAccessBe({ endsAt, command });
  await other.goto(`${APP_URL}/settings`);
  await waitForText(other, "Your Claude sign-in ends on");
  letAccessBe({ problem: { message: "The app isn't signed in to Claude.", command } });

  // Long before the page looks again by itself, which is each minute.
  await waitForText(other, "The app isn't signed in to Claude.", 15_000);
  expect(Date.now()).toBeGreaterThanOrEqual(endsAt);
  expect(await other.evaluate(() => document.body.innerText)).not.toContain("Your Claude sign-in ends on");
});
