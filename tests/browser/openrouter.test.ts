import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { judged, OPENROUTER_URL } from "../fakeModel";
import { GOOD_KEY, KEY_WITHOUT_CAP, KEY_WITHOUT_CREDIT } from "../fakeOpenRouter";
import { call, setVariable } from "../install/installs";
import { APP_URL, createProject, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  setVariable(SHARED, "OPENROUTER_URL", OPENROUTER_URL);
  browser = await openBrowser();
  page = await browser.newPage();
});
afterAll(async () => {
  await browser.close();
  // The other tests go by Claude.
  call(SHARED, "modelSettings:chooseProvider", { provider: "claude" });
  call(SHARED, "openRouterKey:remove", {});
  setVariable(SHARED, "OPENROUTER_URL");
});

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const chosen = () => page.$$eval("main select", (all) => all.map((one) => one.selectedOptions[0]!.text));

async function paste(text: string) {
  await page.locator("::-p-aria(OpenRouter key)").wait();
  // From the page itself, or Firefox wouldn't let the page see what is pasted.
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    // Firefox has none in an event that a script makes.
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    document.querySelector("main input[type=password]")!.dispatchEvent(event);
  }, text);
}

test("the Learner pastes a key, has OpenRouter do all jobs, finds another model, and gets a reply", async () => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (/^(http|ws)/.test(request.url()) && new URL(request.url()).host !== new URL(APP_URL).host) outside.push(request.url());
  });
  await createProject(page, "On OpenRouter");
  const thread = page.url();
  await page.goto(`${APP_URL}/settings`);
  await waitForText(page, "Make a key on OpenRouter");

  await paste("sk-or-v1-somebody-elses-key");
  await waitForText(page, "OpenRouter doesn't know this key.");
  await paste(KEY_WITHOUT_CAP);
  await waitForText(page, `Your key ends in ${KEY_WITHOUT_CAP.slice(-4)}.`);
  await waitForText(page, "This key has no spending limit.");
  await waitForText(page, "No job uses it yet.");
  expect(await page.content()).not.toContain(KEY_WITHOUT_CAP);
  await press("button", "Replace key");
  await paste(GOOD_KEY);
  await waitForText(page, "$3.40 of $10 used this month.");

  await press("button", "Use OpenRouter for all three jobs");
  await expect.poll(chosen).toEqual(["Sonnet 5.6 (OpenRouter)", "Low", "Sonnet 5.6 (OpenRouter)", "Low", "Haiku 5.5 (OpenRouter)", "High"]);

  await page.setViewport({ width: 390, height: 844 });
  const box = await page.locator("::-p-aria([role='combobox'][name='Model for tutoring'])").waitHandle();
  await box.select("find");
  await page.locator("::-p-aria(A model on OpenRouter for tutoring)").wait();
  await page.keyboard.type("glm z.ai");
  const found = () => page.$$eval("ul[aria-label='Models found'] button", (all) => all.map((one) => one.innerText));
  await expect.poll(found).toEqual(["Z.ai: GLM 5.3 z-ai/glm-5.3", "Z.ai: GLM 5.3 (free) z-ai/glm-5.3:free"]);
  const wide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
  expect(wide).toBe(0);
  await page.locator("ul[aria-label='Models found'] button").click();
  await expect.poll(async () => (await chosen())[0]).toBe("z-ai/glm-5.3");
  // Which shows once it is saved. Until then the browser asks before it leaves the page.
  await waitForText(page, "This model can't read images");

  await page.setViewport({ width: 1400, height: 900 });
  await page.goto(thread);
  await sendMessage(page, "Hi", [judged("other"), "Hello from ", 500, "OpenRouter."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Hello from OpenRouter."), 10_000);
  expect(outside).toEqual([]);

  // No price is in the Thread. What it cost is in Settings, also at a phone's width.
  expect(await page.$eval("main", (main) => main.innerText)).not.toContain("$");
  await page.goto(`${APP_URL}/settings`);
  // Not in the Thread, where a narrow window changes the history for the open panel.
  await page.setViewport({ width: 390, height: 844 });
  await press("tab", "Spending");
  await waitForText(page, "On OpenRouter");
  await waitForText(page, "Other use of your key this month");
  const tooWide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
  expect(tooWide).toBe(0);
  await page.setViewport({ width: 1400, height: 900 });

  // Without the key, the notice says so at once.
  await page.goto(`${APP_URL}/settings`);
  await press("button", "Remove key…");
  await press("button", "Remove key");
  await waitForText(page, "The app has no OpenRouter key.");
});

test("a Learner without credit gets free models, says which may train on what they send, and sees how many requests are left", async () => {
  await createProject(page, "For nothing");
  const thread = page.url();
  await page.goto(`${APP_URL}/settings`);
  await waitForText(page, "Make a key on OpenRouter");
  // From the test before.
  await press("button", "Use Claude Pro for all three jobs");
  await paste(KEY_WITHOUT_CREDIT);
  await waitForText(page, "9 of 50 free requests left today.");
  await press("button", "Use OpenRouter for all three jobs");
  await expect.poll(chosen).toEqual(Array(3).fill("Free models (OpenRouter)"));

  await waitForText(page, "These models are free because the companies that run them may train on what they are sent.");
  await waitForText(page, "Not allowed to train, which they accept: z-ai/glm-5.3.");
  // The no comes first, because the other browser's yes may still be there.
  await press("button", "Don't use particle-ai/particle-1");
  await waitForText(page, "particle-ai/particle-1: not used");
  await press("button", "Allow particle-ai/particle-1 to train");
  await waitForText(page, "particle-ai/particle-1: may train");

  await page.goto(thread);
  await waitForText(page, "9 free requests left today.");
  await sendMessage(page, "Hi", [judged("other"), "Hello for nothing."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Hello for nothing."), 10_000);
});
