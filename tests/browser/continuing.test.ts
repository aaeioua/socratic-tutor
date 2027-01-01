import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, inject, test, vi } from "vitest";
import { judged, OPENROUTER_URL } from "../fakeModel";
import { GOOD_KEY } from "../fakeOpenRouter";
import { call, setVariable } from "../install/installs";
import { createProject, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";

// The browsers share the app, and an answer on extra usage holds for hours. So each uses up the allowance of another model, which no other test asks.
const MODEL = inject("browser") === "chrome" ? "no-levels" : "only-medium";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  setVariable(SHARED, "OPENROUTER_URL", OPENROUTER_URL);
  call(SHARED, "openRouterKey:save", { key: GOOD_KEY });
  browser = await openBrowser();
  page = await browser.newPage();
});
afterAll(async () => {
  await browser.close();
  // The other tests go by Claude.
  call(SHARED, "modelSettings:chooseProvider", { provider: "claude" });
  call(SHARED, "modelSettings:chooseModel", { job: "tutoring", model: "claude-sonnet-5-6" });
  call(SHARED, "openRouterKey:remove", {});
  setVariable(SHARED, "OPENROUTER_URL");
});

const press = (name: string) => page.locator(`::-p-aria([role='button'][name='${name}'])`).click();
const follow = (name: string) => page.locator(`::-p-aria([role='link'][name='${name}'])`).click();
const gone = (text: string) => page.waitForFunction((text) => !document.body.innerText.includes(text), {}, text);
const replies = (text: string) => vi.waitFor(async () => expect(await latestReply(page)).toBe(text), 10_000);

test("the Learner goes on with a model on OpenRouter when Claude can't answer, and changes back", async () => {
  await createProject(page, "Going on");
  await sendMessage(page, "Hi", [{ message: "Your Claude allowance is used up." }, judged("other"), "Hello from OpenRouter."]);
  await waitForText(page, "Not answered. Your Claude allowance is used up.");
  await press("Continue on Sonnet 5.6 (OpenRouter), which costs money");
  await replies("Hello from OpenRouter.");
  await waitForText(page, "Tutoring now uses Sonnet 5.6 (OpenRouter), in every project without a model of its own.");

  await page.setViewport({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewport({ width: 1400, height: 900 });

  await press("Change back to Sonnet 5.6");
  await gone("Tutoring now uses");
});

test("the Learner is asked about paid extra usage, says no, and changes that in Settings", async () => {
  call(SHARED, "modelSettings:chooseModel", { job: "tutoring", model: MODEL });
  await createProject(page, "Extra usage");
  await sendMessage(page, "Hi", [{ extraUsage: { onlyModel: true } }, judged("other"), "Maybe charged."]);
  await replies("Maybe charged.");
  await waitForText(page, "One message may have been charged already.");
  await press("Don't use it");
  await gone("One message may have been charged already.");
  await sendMessage(page, "More", [judged("other"), "Charged."]);
  await waitForText(page, "you didn't allow paid extra usage.");

  // By the page's own links. A new address could come before the app has heard that the message is saved, and then the browser asks.
  await follow("Settings");
  await waitForText(page, "You didn't allow paid extra usage until it returns.");
  await press("Use paid extra usage");
  await waitForText(page, "You allowed paid extra usage until it returns.");
  await follow("Extra usage");
  await press("Send again");
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Charged."), 10_000);
});
