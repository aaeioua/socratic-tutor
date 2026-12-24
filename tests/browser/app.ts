// What the browser tests share.
import puppeteer, { type Page } from "puppeteer-core";
import type { Step } from "../fakeModel";

export const APP_URL = "http://localhost:3999";

const MESSAGE_BOX = "::-p-aria([role='textbox'][name='Your message'])";

export function openBrowser() {
  return puppeteer.launch({
    browser: "firefox",
    executablePath: "/usr/bin/firefox",
    // Wide enough for all three columns.
    defaultViewport: { width: 1400, height: 900 },
  });
}

export async function createProject(page: Page, name: string) {
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  await page.locator("::-p-aria([role='textbox'][name='What do you want to learn?'])").fill(name);
  await page.locator("::-p-aria([role='button'][name='Create Project'])").click();
  await page.locator(MESSAGE_BOX).wait();
}

/** Sends a message that tells the fake how to answer it. */
export async function sendMessage(page: Page, text: string, script: Step[]) {
  const message = `${text}\n\`\`\`script\n${JSON.stringify(script)}\n\`\`\``;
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
