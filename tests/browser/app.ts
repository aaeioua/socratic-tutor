// What the browser tests share.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import type { ElementHandle, Page } from "puppeteer-core";
import { expect, inject, vi } from "vitest";
import type { Step } from "../fakeModel";
import { makePdf, prose } from "../pdf";
import { composeOn } from "./compose";
import type { App } from "./compose";

/** The copy of the app that the tests share. */
export const SHARED = inject("app");
export const APP_URL = SHARED.url;

const MESSAGE_BOX = "::-p-aria([role='textbox'][name='Your message'])";

/** The browser this run is in, on a system that is set to light or dark. A phone is narrow and has a touch screen. */
export function openBrowser(system: "light" | "dark" = "light", device: "computer" | "phone" = "computer") {
  const isPhone = device === "phone";
  // A computer's is wide enough for all three columns.
  const defaultViewport = isPhone ? { width: 390, height: 844 } : { width: 1400, height: 900 };
  if (inject("browser") === "chrome") {
    return puppeteer.launch({
      executablePath: inject("chrome"),
      args: [`--blink-settings=preferredColorScheme=${system === "dark" ? 0 : 1}`],
      defaultViewport: { ...defaultViewport, isMobile: isPhone, hasTouch: isPhone },
    });
  }
  return puppeteer.launch({
    browser: "firefox",
    executablePath: "/usr/bin/firefox",
    // Puppeteer can't change it later in Firefox.
    extraPrefsFirefox: {
      "layout.css.prefers-color-scheme.content-override": system === "dark" ? 0 : 1,
      // 1 is a finger. Without these it is the computer's own mouse.
      ...(isPhone && { "ui.primaryPointerCapabilities": 1, "ui.allPointerCapabilities": 1 }),
    },
    defaultViewport,
  });
}

/** Starts the shared copy again with these settings, or with none, and waits until it is open, or until it says that it has no password. */
export async function restartWith(settings: Pick<App, "password" | "listen">) {
  composeOn({ ...SHARED, ...settings }, ["up", "-d", "--force-recreate"]);
  const { password, listen } = settings;
  const isReady = async () => {
    const answer = await fetch(APP_URL);
    if (listen && !password) expect(await answer.text()).toContain("without a password");
    else expect(answer.status).toBe(password ? 401 : 200);
  };
  await vi.waitFor(isReady, { timeout: 120_000, interval: 500 });
}

/** Starts a Project from a small PDF with its name, and opens it ready for a message. */
export async function createProject(page: Page, name: string) {
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, `${name}.pdf`, makePdf([prose(["A", "group", "is", "a", "set."])]));
  // On a phone, the left column is in the menu.
  if (page.viewport()!.width < 768) await page.locator("::-p-aria([role='button'][name='Open the menu'])").click();
  await page.locator("::-p-aria([role='link'][name='New thread'])").click();
  await page.locator(MESSAGE_BOX).wait();
}

/** As if picked in the window that "Choose a file" opens. */
export async function chooseFile(page: Page, name: string, content: Uint8Array) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-"));
  try {
    const file = path.join(folder, name);
    fs.writeFileSync(file, content);
    const input = await page.waitForSelector("main input[type=file]");
    await (input as ElementHandle<HTMLInputElement>).uploadFile(file);
    // The browser reads the file only when it sends it. On GitHub, a large one can take longer than a page's own timeout.
    const isTaken = () => /\/sources\/(?!new)|isn't (?:a PDF|text)/.test(location.pathname + document.body.innerText);
    await page.waitForFunction(isTaken, { timeout: 20_000 });
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
}

export async function waitForText(page: Page, text: string, timeout = 10_000) {
  // There is no body for a moment while one page gives way to the next.
  const shows = (text: string) => (document.body as HTMLElement | null)?.innerText.includes(text) ?? false;
  await page.waitForFunction(shows, { timeout }, text);
}

/** Sends a message that tells the fake how to answer it. */
export async function sendMessage(page: Page, text: string, ...scripts: Step[][]) {
  const written = scripts.map((script) => `\`\`\`script\n${JSON.stringify(script)}\n\`\`\``);
  const message = [text, ...written].join("\n");
  const box = await page.locator(MESSAGE_BOX).waitHandle();
  await box.focus();
  // As if pasted. Typed out, the first new line would be Enter, which sends it.
  await page.evaluate((pasted) => document.execCommand("insertText", false, pasted), message);
  await page.locator("::-p-aria([role='button'][name='Send'])").click();
}

/** The text of the latest reply as the Learner sees it, or "" before there is one. */
export function latestReply(page: Page) {
  return page.evaluate(() => {
    const replies = document.querySelectorAll<HTMLElement>("li[aria-label='Tutor'] .markdown");
    return [...replies].at(-1)?.innerText ?? "";
  });
}

/**
 * Where the first line of text is on the book's page, in points from the top of
 * a letter-sized page. The tests' PDFs differ in it, so it tells pages apart.
 */
export function firstLineDrawn(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return undefined;
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
    const firstDark = data.findIndex((value, i) => i % 4 === 0 && value < 100);
    return firstDark < 0 ? undefined : Math.round((firstDark / 4 / width / height) * 792);
  });
}

/** As if the Learner pasted this into the box for the OpenRouter key. */
export async function pasteKey(page: Page, text: string) {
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
