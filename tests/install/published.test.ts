// The build that is published, which is without Claude Code.
import fs from "node:fs";
import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { version } from "../../package.json";
import { latestReply, openBrowser, pasteKey, sendMessage, waitForText } from "../browser/app";
import { composeOn, ENGINE, makeBuild, newApp, remove } from "../browser/compose";
import type { App } from "../browser/compose";
import { judged, OLLAMA_ADDRESS, OPENROUTER_URL } from "../fakeModel";
import { KEY_WITHOUT_CAP } from "../fakeOpenRouter";
import { answers, call, copiesOf, replies, restored, run, script, send, setVariable, start, threadsOf } from "./installs";

const APP: App = { ...(await newApp("published")), build: "published" };
/** The copy that tests/install/backup.test.ts has too, one after the other. */
const PRIVATE: App = { ...(await newApp("empty")), build: "private" };

let browser: Browser;
let page: Page;

beforeAll(async () => {
  remove(APP);
  remove(PRIVATE);
  makeBuild(PRIVATE);
  composeOn(PRIVATE, ["up", "-d"]);
  makeBuild(APP);
  await start(APP);
  await Promise.all([answers(APP), answers(PRIVATE)]);
  const fakes = `import { openModelAddress } from "./server/fakeModel.ts"; openModelAddress(3002, "");`;
  // Not with `exec -d`, which Podman's Compose takes and then waits all the same.
  run(APP, "app", "sh", "-c", 'node --input-type=module -e "$0" > /tmp/fakes.log 2>&1 &', fakes);
  setVariable(APP, "OPENROUTER_URL", OPENROUTER_URL);
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(10_000);
}, 400_000);
afterAll(async () => {
  await browser.close();
  remove(APP);
  remove(PRIVATE);
}, 60_000);

const text = () => page.evaluate(() => document.body.innerText);
const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();

// The app's own code that asks Claude Code, and what two packages have for writing its settings and reading its web page.
const OTHERS = /^\/app\/(server\/claude\w*(\.test)?\.ts$|convex\/withoutClaude\.test\.ts$|node_modules\/(convex|defuddle)\/)/;

/** Every file and folder in the image that by its name is Claude's or Anthropic's. */
function claudeFilesIn(app: App) {
  const found = run(app, "app", "find", "/", "-xdev", "(", "-iname", "*claude*", "-o", "-iname", "*anthropic*", ")", "-prune", "-print");
  return found.split("\n").filter((file) => file && !OTHERS.test(file));
}

test("the image holds nothing of Claude Code and no claude-login, which a private build has", () => {
  expect(claudeFilesIn(APP)).toEqual([]);
  expect(claudeFilesIn(PRIVATE)).toEqual(expect.arrayContaining(["/app/node_modules/@anthropic-ai", "/usr/local/bin/claude-login"]));
});

test("the first page offers no Claude Pro, a Backup from a private build leads to Models and keeps its messages, and OpenRouter and Ollama tutor", async () => {
  await page.goto(APP.url);
  await waitForText(page, "Connect a model to begin");
  await expect.poll(() => page.$$eval("main input[type=radio]", (all) => all.map((one) => one.getAttribute("aria-label")))).toEqual(["OpenRouter", "Ollama"]);
  expect(await text()).not.toContain("Claude");

  // Nobody has chosen a model in this data, which in a private build means Claude.
  run(PRIVATE, "app", "load-sample");
  const before = threadsOf(PRIVATE);
  send(PRIVATE, before.threads[0]!, "From before", [judged("other"), "With Claude."]);
  await replies(PRIVATE, before.threads[0]!, { status: "complete" });
  // Not the one that the app makes on its start, which is from before.
  script(PRIVATE, `import { makeBackup } from "./server/backup.ts"; import { thisInstall } from "./server/install.ts"; await makeBackup("/backups", thisInstall);`);
  const copy = copiesOf(PRIVATE).at(-1)!;
  // All of it, because the books lie beside the copies.
  fs.cpSync(PRIVATE.backups, APP.backups, { recursive: true });
  await restored(APP, copy);

  await page.goto(`${APP.url}/projects/${before.project}/threads/${before.threads[0]}`);
  await waitForText(page, "With Claude.");
  await waitForText(page, "This install can't use Claude.");
  await sendMessage(page, "Still there?");
  await vi.waitFor(async () => expect((await text()).match(/This install can't use Claude\./g)).toHaveLength(2), { timeout: 20_000, interval: 500 });
  expect(await text()).toContain("Still there?");
  expect(await text()).not.toMatch(/sign(ed)? in|claude-login/);
  const thread = page.url();

  await press("link", "Open Models");
  await pasteKey(page, KEY_WITHOUT_CAP);
  await press("button", "Use OpenRouter for all three jobs");
  await page.waitForFunction(() => !document.body.innerText.includes("This install can't use Claude."));
  expect(await text()).not.toContain("Claude Pro");
  await page.goto(thread);
  await waitForText(page, "Still there?");
  await sendMessage(page, "And now?", [judged("other"), "From OpenRouter."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("From OpenRouter."), 20_000);

  call(APP, "ollamaAddress:save", { address: OLLAMA_ADDRESS });
  const [model] = call(APP, "modelSettings:offeredOnOllama", {}) as { model: string }[];
  call(APP, "modelSettings:chooseModel", { job: "tutoring", provider: "ollama", model: model!.model });
  await sendMessage(page, "And here?", [judged("other"), "From Ollama."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("From Ollama."), 20_000);
});

test("Settings says which version runs, and that a new compose.yaml updates it, or a new build in a private one", async () => {
  await page.goto(`${APP.url}/settings/version`);
  await waitForText(page, `Version ${version} of the app`);
  expect(await text()).toContain("doesn't look for new versions");
  expect(await text()).toContain("compose.yaml");
  expect(await page.$$eval("main pre", (all) => all.map((one) => one.innerText))).toEqual([`${ENGINE} compose up -d`]);

  await page.goto(`${PRIVATE.url}/settings/version`);
  await waitForText(page, `Version ${version} of the app`);
  expect(await page.$$eval("main pre", (all) => all.map((one) => one.innerText))).toEqual([`${ENGINE} compose up -d --build --force-recreate`]);
});

test("Settings leads to the licences of everything in the image, and there is nothing of Claude Code among them", async () => {
  await page.goto(`${APP.url}/settings/version`);
  const address = await page.locator("::-p-aria([role='link'][name='All licences and notices'])").map((link) => (link as HTMLAnchorElement).href).wait();
  const notices = await (await fetch(address)).text();
  // The app, the sample, a package, one that is compiled into another, a font, and the styles.
  for (const one of ["MIT License", "GNU Free Documentation License", "\nreact 1", "Tesseract (in @llamaindex/liteparse)", "KaTeX's fonts", "\ntailwindcss 4"]) expect(notices).toContain(one);
  expect(notices).not.toContain("claude-agent-sdk");
});
