import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { judged, OLLAMA_ADDRESS } from "../fakeModel";
import { call, setVariable } from "../install/installs";
import { APP_URL, createProject, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { ENGINE } from "./compose";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
  page = await browser.newPage();
});
afterAll(async () => {
  await browser.close();
  // The other tests go by Claude.
  call(SHARED, "modelSettings:chooseProvider", { provider: "claude" });
  call(SHARED, "ollamaAddress:remove", {});
  setVariable(SHARED, "OLLAMA_BESIDE", "");
});

const press = (name: string) => page.locator(`::-p-aria([role='button'][name='${name}'])`).click();
const chosen = () => page.$$eval("main select", (all) => all.map((one) => one.selectedOptions[0]!.text));
const fill = (name: string, text: string) => page.locator(`::-p-aria([role='textbox'][name="${name}"])`).fill(text);

async function pick(job: string, value: string) {
  const box = await page.locator(`::-p-aria([role='combobox'][name='Model for ${job}'])`).waitHandle();
  await box.select(value);
}

test("the Learner enters Ollama's address, picks a model for tutoring and none for pages, and gets a reply", async () => {
  await createProject(page, "On Ollama");
  const thread = page.url();
  await page.goto(`${APP_URL}/settings`);
  await waitForText(page, "This is where the app finds an Ollama that runs on this computer itself.");
  expect(await page.$$eval("main input[type=text]", (all) => all.map(({ value }) => value))).toContain("host.docker.internal:11434");

  await fill("Ollama's address", "nobody:11434");
  await press("Connect");
  await waitForText(page, "The app can't reach Ollama at nobody:11434.");
  await fill("Ollama's address", OLLAMA_ADDRESS);
  await press("Connect");
  await waitForText(page, "No job uses it yet. Above, choose one of its models for a job.");

  await page.setViewport({ width: 390, height: 844 });
  const forPages = () => page.$$eval("select[aria-label='Model for reading pages'] option", (all) => all.map(({ text }) => text).filter((text) => text.includes("Ollama")));
  await expect.poll(forPages).toEqual(["seer:4b (Ollama)"]);
  await pick("tutoring", "ollama:thinker:20b");
  await waitForText(page, "This model can't read images");
  await pick("reading pages", "none");
  await waitForText(page, "With none, the app goes by the text in the file itself");
  expect(await chosen()).toEqual(["thinker:20b (Ollama)", "Low", "Sonnet 5.6", "Low", "None, use the text in the file"]);
  await fill("Context, in tokens", "100");
  await press("Save context");
  await waitForText(page, "The context can be from 8,192 to 1,048,576 tokens.");
  const wide = await page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
  expect(wide).toBe(0);

  await page.setViewport({ width: 1400, height: 900 });
  await page.goto(thread);
  await sendMessage(page, "Hi", [judged("other"), "Hello from ", 500, "Ollama."]);
  await expect.poll(() => latestReply(page)).toBe("Hello from Ollama.");
});

test("the Learner sees how to run Ollama beside the app, and then uses it without an address", async () => {
  call(SHARED, "ollamaAddress:remove", {});
  await page.goto(`${APP_URL}/settings`);
  await waitForText(page, "Beside the app (recommended)");
  const commands = () => page.$$eval("main pre", (all) => all.map((one) => one.innerText));
  expect(await commands()).toEqual(["COMPOSE_PROFILES=ollama", `${ENGINE} compose up -d --force-recreate`]);

  // As the start-up script does when Compose runs one.
  setVariable(SHARED, "OLLAMA_BESIDE", OLLAMA_ADDRESS);
  await waitForText(page, "Ollama runs beside the app.");
  expect(await commands()).toEqual([`${ENGINE} compose exec ollama ollama pull MODEL`]);
  await pick("tutoring", "ollama:seer:4b");
  await expect.poll(chosen).toContain("seer:4b (Ollama)");

  setVariable(SHARED, "OLLAMA_BESIDE", "");
  await waitForText(page, "The app has no Ollama any more.");
});
