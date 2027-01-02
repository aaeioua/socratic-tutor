// An install of its own, which each test begins with nothing in it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, ElementHandle, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { FREE_MODELS } from "../../convex/freeModels";
import type { Access } from "../../convex/model";
import { ACCESS_FILE, CLAUDE_MODELS_FILE, DROPPED_FILE, OLLAMA_ADDRESS, OPENROUTER_URL } from "../fakeModel";
import { KEY_WITHOUT_CAP, KEY_WITHOUT_CREDIT } from "../fakeOpenRouter";
import { answers, call, copiesOf, run, script, setVariable } from "../install/installs";
import { openBrowser, pasteKey, waitForText } from "./app";
import { composeOn, ENGINE, newApp, remove } from "./compose";

const NEW = await newApp("new");
/** In its container, all that was in it at first. */
const EMPTY = "/tmp/empty.zip";
const COMMAND = `${ENGINE} compose exec app claude-login`;
const SIGNED_OUT: Access = { problem: { message: "The app isn't signed in to Claude. In the app's folder, run:", command: COMMAND } };
const convex = (...args: string[]) => script(NEW, `import { convex } from "./server/convex.ts"; await convex(${JSON.stringify(args)});`);

let browser: Browser;
let page: Page;

beforeAll(async () => {
  remove(NEW);
  composeOn(NEW, ["up", "-d"]);
  await answers(NEW);
  setVariable(NEW, "OPENROUTER_URL", OPENROUTER_URL);
  // The app makes a Backup on start, which has nothing in it yet. A later one of the same day takes its place.
  const copy = await vi.waitUntil(() => copiesOf(NEW)[0], { timeout: 60_000, interval: 500 });
  run(NEW, "app", "cp", `/backups/${copy}/data.zip`, EMPTY);
}, 300_000);
afterAll(() => remove(NEW), 60_000);

beforeEach(() => {
  call(NEW, "openRouterKey:remove", {});
  convex("import", "--replace-all", "--yes", EMPTY);
  letAccessBe(SIGNED_OUT);
  run(NEW, "app", "rm", "-f", CLAUDE_MODELS_FILE, DROPPED_FILE);
}, 90_000);
afterEach(() => browser.close());

/** What the app hears from now on when it asks how its sign-in stands. */
const letAccessBe = (access: Access) => write(ACCESS_FILE, JSON.stringify(access));
const write = (file: string, text: string) => run(NEW, "app", "sh", "-c", 'echo "$0" > "$1"', text, file);

async function open(device: "computer" | "phone" = "computer") {
  browser = await openBrowser("light", device);
  page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(NEW.url);
  await waitForText(page, "Connect a model to begin");
}

const text = () => page.evaluate(() => document.body.innerText);
const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const fill = (name: string, text: string) => page.locator(`::-p-aria([role='textbox'][name="${name}"])`).fill(text);
const providers = () => page.$$eval("main input[type=radio]", (all) => all.map((one) => one.getAttribute("aria-label")));
const tooWide = () => page.$$eval("main, main *", (all) => all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length);
const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).innerText || document.activeElement!.getAttribute("aria-label") || document.activeElement!.getAttribute("placeholder"));

/** Goes on with Tab until this has the focus. */
async function tabTo(name: string) {
  const passed: unknown[] = [];
  for (let times = 0; times < 40; times++) {
    const now = await focused();
    if (now?.startsWith(name)) return;
    passed.push(now?.slice(0, 40));
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab doesn't lead to "${name}", but to ${JSON.stringify(passed)}.`);
}

test("the Learner tries each provider, loses nothing when the page is loaded again, and goes on to a new Project", async () => {
  await open();
  expect(await page.$("aside")).toBeNull();
  // Nobody has chosen Claude yet.
  expect(await text()).not.toContain("isn't signed in");
  await expect.poll(providers).toEqual(["OpenRouter", "Ollama", "Claude Pro"]);

  await press("radio", "OpenRouter");
  await waitForText(page, "It is best to give it a monthly spending limit there.");
  await pasteKey(page, "sk-or-v1-somebody-elses-key");
  await waitForText(page, "OpenRouter doesn't know this key.");
  await pasteKey(page, KEY_WITHOUT_CAP);
  await waitForText(page, "This key has no spending limit.");
  await waitForText(page, "Models: Sonnet 5.6 (OpenRouter) and Haiku 5.5 (OpenRouter)");
  await waitForText(page, "Sonnet 5.6 (OpenRouter) at low effort judged one wrong answer rightly in 1 second");
  await waitForText(page, "Start learning");

  await page.reload();
  await waitForText(page, `Your key ends in ${KEY_WITHOUT_CAP.slice(-4)}.`);
  expect(await page.$eval("main input[type=radio]:checked", (one) => one.getAttribute("aria-label"))).toBe("OpenRouter");
  await waitForText(page, "Start learning");

  await press("radio", "Ollama");
  await waitForText(page, "Beside the app (recommended)");
  expect(await text()).not.toContain("Start learning");
  await fill("Ollama's address", "nobody:11434");
  await press("button", "Connect");
  await waitForText(page, "The app can't reach Ollama at nobody:11434.");
  await fill("Ollama's address", OLLAMA_ADDRESS);
  await press("button", "Connect");
  await waitForText(page, "Models: seer:4b (Ollama)");
  await waitForText(page, "seer:4b (Ollama) judged one wrong answer rightly");

  await press("radio", "Claude Pro");
  await waitForText(page, COMMAND);
  expect(await text()).not.toContain("Start learning");
  letAccessBe(null);
  await waitForText(page, "The app is signed in to Claude.", 15_000);
  await waitForText(page, "Models: Sonnet 5.6 and Haiku 5.5");

  // One that takes a wrong answer for right is no reason not to begin.
  await page.locator("summary ::-p-text(Models:)").click();
  await (await page.locator("::-p-aria([role='combobox'][name='Model for tutoring'])").waitHandle()).select("text-only");
  await waitForText(page, "It took the answer for right.");
  await press("button", "Start learning");
  await waitForText(page, "What do you want to learn?");
  expect(new URL(page.url()).pathname).toBe("/new");
  await page.goto(NEW.url);
  await waitForText(page, "What do you want to learn?");
  expect(call(NEW, "modelSettings:get", {})).toMatchObject({ tutoring: { model: "text-only" } });
}, 120_000);

test("on a phone with the keyboard alone, a key without credit leads to the free models, with what they may do and how many requests are left", async () => {
  await open("phone");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  // Before it is there, Tab leads out of the page to the browser's own buttons.
  await waitForText(page, "OpenRouter key");
  await tabTo("Paste it here");
  await page.keyboard.type(KEY_WITHOUT_CREDIT);
  await page.keyboard.press("Enter");
  await waitForText(page, "9 of 50 free requests left today.");
  await waitForText(page, "OpenRouter takes only so many requests to them a day");
  await waitForText(page, "These models are free because the companies that run them may train on what they are sent.");
  await waitForText(page, "Start learning");
  expect(await tooWide()).toBe(0);

  await tabTo("Models:");
  await page.keyboard.press("Enter");
  await waitForText(page, "Building the concept map");
  expect(await tooWide()).toBe(0);
  await tabTo("Start learning");
  await page.keyboard.press("Enter");
  await waitForText(page, "What do you want to learn?");
});

test("if OpenRouter drops a model that the app starts with, the Learner chooses others there, and if Claude Code can't be asked, the page says so", async () => {
  write(DROPPED_FILE, "anthropic/claude-sonnet-5.6");
  write(CLAUDE_MODELS_FILE, "unknown");
  await open();
  await waitForText(page, "The app couldn't find out whether Claude Pro can be used here.");
  await press("radio", "OpenRouter");
  await pasteKey(page, KEY_WITHOUT_CAP);
  await waitForText(page, "OpenRouter doesn't list anthropic/claude-sonnet-5.6 any more.");
  expect(await text()).not.toContain("Start learning");
  await page.locator("summary ::-p-text(Choose the models yourself)").click();
  const choose = async (job: string, model: string) =>
    await (await page.locator(`::-p-aria([role='combobox'][name='Model for ${job}'])`).waitHandle()).select(model);
  await choose("tutoring", `openrouter:${FREE_MODELS}`);
  await choose("building the concept map", `openrouter:${FREE_MODELS}`);
  // One job is still Claude's, which isn't connected.
  await vi.waitFor(() => expect(call(NEW, "modelSettings:get", {})).toMatchObject({ concept_map: { model: FREE_MODELS } }), { timeout: 10_000, interval: 500 });
  expect(await text()).not.toContain("Start learning");
  await choose("reading pages", "none");
  await press("button", "Start learning");
  await waitForText(page, "What do you want to learn?");
});

test("an Ollama beside the app is found by itself, and without Claude Code there is no Claude Pro", async () => {
  write(CLAUDE_MODELS_FILE, "none");
  setVariable(NEW, "OLLAMA_BESIDE", OLLAMA_ADDRESS);
  try {
    await open();
    await waitForText(page, "Ollama runs beside the app.");
    await waitForText(page, `${ENGINE} compose exec ollama ollama pull MODEL`);
    await waitForText(page, "Start learning");
    expect(await providers()).toEqual(["OpenRouter", "Ollama"]);
  } finally {
    setVariable(NEW, "OLLAMA_BESIDE", "");
  }
});

test("the Learner restores a downloaded Backup without connecting anything, and hears what to connect again", async () => {
  call(NEW, "openRouterKey:save", { key: KEY_WITHOUT_CAP });
  call(NEW, "modelSettings:chooseProvider", { provider: "openrouter" });
  call(NEW, "goals:start", { goal: "Knots" });
  await vi.waitFor(() => expect(call(NEW, "projects:list", {})).toMatchObject([{ name: "About Knots" }]), { timeout: 20_000, interval: 500 });
  const copy = script(
    NEW,
    `import { copiesIn, makeBackup } from "./server/backup.ts"; import { thisInstall } from "./server/install.ts";
     await makeBackup("/backups", thisInstall); console.log((await copiesIn("/backups")).toSorted().at(-1));`,
  ).split("\n").at(-1)!;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-first-run-"));
  const file = path.join(folder, "backup.zip");
  fs.writeFileSync(file, Buffer.from(await (await fetch(`${NEW.url}/backups/${copy}`, { method: "POST" })).arrayBuffer()));
  // As on another computer.
  call(NEW, "openRouterKey:remove", {});
  convex("import", "--replace-all", "--yes", EMPTY);

  await open();
  await page.locator("summary ::-p-text(I have a backup)").click();
  const input = (await page.waitForSelector("main input[type=file]")) as ElementHandle<HTMLInputElement>;
  await input.uploadFile(file);
  await waitForText(page, "This replaces everything in the app", 20_000);
  await press("button", "Replace everything");
  await waitForText(page, "About Knots", 120_000);
  await waitForText(page, "your OpenRouter key has to be entered again");
  fs.rmSync(folder, { recursive: true });
}, 200_000);
