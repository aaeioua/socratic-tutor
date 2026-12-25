import type { Page } from "puppeteer-core";
import { expect, onTestFinished, test } from "vitest";
import { APP_URL, openBrowser } from "./app";

test.each([
  { system: "light", other: "dark", name: "Dark" },
  { system: "dark", other: "light", name: "Light" },
] as const)("a $system system's theme is used until the Learner chooses $name", async ({ system, other, name }) => {
  const browser = await openBrowser(system);
  onTestFinished(() => browser.close());
  const otherTab = await browser.newPage();
  // The last one opened is in front, where it can be clicked.
  const page = await browser.newPage();
  for (const tab of [page, otherTab]) {
    tab.setDefaultTimeout(5000);
    await tab.goto(APP_URL);
  }
  // The words, as the Learner does. The radio button beside them is hidden.
  const theme = (name: string) => page.locator(`::-p-text(${name})`);

  await theme("Auto").wait();
  expect(await look(page)).toBe(system);

  await theme(name).click();
  await expect.poll(() => look(page)).toBe(other);
  await expect.poll(() => look(otherTab)).toBe(other);
  await page.reload();
  expect(await look(page)).toBe(other);

  await theme("Auto").click();
  await expect.poll(() => look(page)).toBe(system);
});

/** Dark if the page's text is lighter than what is behind it. */
function look(page: Page) {
  return page.evaluate(() => {
    const { color, backgroundColor } = getComputedStyle(document.body);
    const [text = 0, ground = 0] = [color, backgroundColor].map((colour) => Number(/\d+/.exec(colour)?.[0]));
    return text > ground ? "dark" : "light";
  });
}
