import { execFileSync } from "node:child_process";
import os from "node:os";
import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { finds, judged } from "../fakeModel";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, latestReply, openBrowser, restartWith, sendMessage, SHARED, waitForText } from "./app";
import { ENGINE } from "./compose";

const PASSWORD = "only for this test";
const LISTEN = "0.0.0.0";
const PANEL = "aside[aria-label='Book and Concepts']";
const SOON = { timeout: 10_000 };

let browser: Browser;
let page: Page;
/** The app as another device on the network opens it. */
let address: string;

beforeAll(async () => {
  const own = Object.values(os.networkInterfaces()).flatMap((all) => all ?? []);
  const outside = own.find(({ family, internal }) => family === "IPv4" && !internal);
  if (!outside) throw new Error("This computer is on no network, and the test needs its address there.");
  address = `http://${outside.address}:${new URL(APP_URL).port}`;
  browser = await openBrowser("light", "phone");
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
});
afterAll(async () => {
  await browser.close();
  await restartWith({});
}, 150_000);

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();

test("without LISTEN, the network gets no answer", async () => {
  expect((await fetch(APP_URL)).status).toBe(200);
  await expect(fetch(address)).rejects.toThrow("fetch failed");
});

test("open to the network without a password, an open page and every other address say how to set one", async () => {
  await page.goto(APP_URL);
  await page.waitForSelector("main h1");
  await restartWith({ listen: LISTEN });

  const heading = "The app is open to your network without a password";
  await waitForText(page, heading, 30_000);
  await page.goto(`${address}/settings`);
  await waitForText(page, heading);
  expect(await page.$$eval("pre", (all) => all.map((one) => one.innerText))).toContainEqual(expect.stringMatching(/^PASSWORD=/));
}, 150_000);

test("over plain http from the network, the Learner signs in, adds a PDF, talks, and opens the book at a Citation", async () => {
  await restartWith({ listen: LISTEN, password: PASSWORD });
  await page.goto(`${address}/new`);
  await page.locator("input[type=password]").fill(PASSWORD);
  await press("button", "Open");
  await waitForText(page, "What do you want to learn?");
  const problems: unknown[] = [];
  page.on("pageerror", (error) => problems.push(error));
  // What the browser switches off here, so that the rest shows that the app does without.
  expect(
    await page.evaluate(() => [isSecureContext, typeof crypto.randomUUID, typeof crypto.subtle, typeof navigator.clipboard]),
  ).toEqual([false, "undefined", "undefined", "undefined"]);

  const words = prose(numberedWords(40));
  const cited = { text: "The left cosets of H in G are all of the same size.", x: 100, y: 700 };
  await chooseFile(page, "Algebra.pdf", makePdf([words, [...words, cited]]));
  await waitForText(page, ", 1 Chapter");
  await press("button", "Read");
  await press("button", "Original");
  await page.waitForSelector(`${PANEL} [aria-label="The book's page"][aria-busy=false] canvas`, SOON);
  await press("button", "Close the panel");

  await sendMessage(
    page,
    "Hi",
    [finds({ pages: ["S1 p. 2"] })],
    [judged("other"), 'They match [S1 p. 2 "are all of the same size"].'],
  );
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("They match"), SOON);
  await waitForText(page, "Something's wrong with this reply");
  await page.locator("li[aria-label='Tutor'] .markdown button").click();
  await press("button", "Read the page");
  await press("button", "Original");
  await page.waitForSelector(`${PANEL} [aria-label='The cited lines'] > *`, SOON);
  expect(problems).toEqual([]);
}, 200_000);

test("only the app's port is open", () => {
  const engine = (...args: string[]) => execFileSync(ENGINE, args, { encoding: "utf8" }).trim();
  const ids = engine("ps", "-q", "--filter", `label=com.docker.compose.project=${SHARED.project}`).split("\n");
  expect(ids).toHaveLength(2);
  const open = ids.flatMap((id) => engine("port", id).split("\n")).filter(Boolean);
  expect(open).not.toEqual([]);
  // Docker can name it twice, for both kinds of address.
  for (const line of open) expect(line).toMatch(new RegExp(`^3000/tcp -> .*:${new URL(APP_URL).port}$`));
});

test("Settings explains it with this install's own command and port, and fits a phone", async () => {
  await page.goto(`${address}/settings`);
  await press("tab", "On your phone");
  await waitForText(page, "LISTEN=0.0.0.0");
  const text = await page.$eval("main", (main) => main.innerText);
  const { port } = new URL(APP_URL);
  expect(text).toContain(`${ENGINE} compose up -d --force-recreate`);
  expect(text).toContain(`http://192.168.1.20:${port}`);
  expect(text).toContain(`tailscale serve --bg ${port}`);

  const wide = await page.$$eval("main, main *", (all) =>
    all.filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).map(({ tagName }) => tagName),
  );
  expect(wide).toEqual([]);
});
