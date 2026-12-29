import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import type { Browser, HTTPResponse, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { makePdf } from "../pdf";
import type { PdfPage } from "../pdf";
import { APP_URL, chooseFile, firstLineDrawn, openBrowser, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

let browser: Browser;
let page: Page;
let answers: HTTPResponse[];
let asked: string[];

beforeAll(async () => {
  browser = await openBrowser();
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  answers = [];
  asked = [];
  page.on("request", (request) => asked.push(request.url()));
  page.on("response", (answer) => answers.push(answer));
  await page.goto(`${APP_URL}/new`);
  return () => context.close();
});

/** Page 1 has its text 100 points from the top, page 2 has it at 200, and so on. */
const book = (pageCount: number): PdfPage[] =>
  Array.from({ length: pageCount }, (_, i) => [
    { text: "A group is a set.", x: 72, y: 100 * (i + 1) },
  ]);

const press = (name: string) => page.locator(`::-p-aria([role='button'][name='${name}'])`).click();

/** Which page of the file is drawn, or 0 if none is. */
const pageDrawn = async () => Math.ceil(((await firstLineDrawn(page)) ?? 0) / 100);
const SOON = { timeout: 10_000 };

async function goTo(printed: string) {
  await page.locator("::-p-aria([role='textbox'][name='Page number'])").fill(printed);
  await page.keyboard.press("Enter");
}

test("a large book is read beside the Thread, under the page policy", async () => {
  // Two pages numbered i and ii, then 1 to 4.
  const labels = { 0: "<</S/r>>", 2: "<</S/D>>" };
  await chooseFile(page, "Algebra.pdf", makePdf(book(6), { labels, padding: 67_000_000 }));
  await waitForText(page, ", 1 chapter");

  await press("Read");
  await expect.poll(pageDrawn, SOON).toBe(1);
  await press("Next page");
  await expect.poll(pageDrawn, SOON).toBe(2);
  await goTo("3");
  await expect.poll(pageDrawn, SOON).toBe(5);
  await goTo("99");
  await waitForText(page, "No page is numbered 99.");
  await expect.poll(pageDrawn, SOON).toBe(5);

  await press("Close the panel");
  await press("Open the book and concepts");
  await expect.poll(pageDrawn, SOON).toBe(5);
  await page.reload();
  await expect.poll(pageDrawn, SOON).toBe(5);

  const policy = answers.find((answer) => answer.url().includes("/threads/") || answer.url().endsWith("/new"));
  expect(policy?.headers()["content-security-policy"]).toContain("default-src 'none'");
  // Also has what the policy or the network stopped. What a page holds itself isn't fetched.
  const fetched = asked.filter((url) => !/^(blob|data):/.test(url));
  expect(fetched).toContainEqual(expect.stringContaining("/file/"));
  expect(fetched.filter((url) => !url.startsWith(`${APP_URL}/`))).toEqual([]);
  // Only parts of the file came, and they are a small share of it.
  const parts = answers.filter((answer) => answer.status() === 206);
  const sent = parts.reduce((sum, part) => sum + Number(part.headers()["content-length"]), 0);
  expect(sent).toBeGreaterThan(0);
  expect(sent).toBeLessThan(5_000_000);
});

test("a book opens while another is still being read, and before its own turn", async () => {
  // Each page has letters of its own. A line that is on every page is left out, also if only its numbers differ,
  // and a book left with no text is taken for a scan, which OCR takes minutes to read.
  const inLetters = (n: number) => String(n).replaceAll(/\d/g, (digit) => "abcdefghij"[Number(digit)]!);
  const long: PdfPage[] = Array.from({ length: 4000 }, (_, i) => [{ text: `Set ${inLetters(i)} is a group.`, x: 72, y: 100 }]);
  await chooseFile(page, "Long.pdf", makePdf(long));
  await page.locator("::-p-aria([role='link'][name='Add a source'])").click();
  await page.waitForFunction(() => location.pathname.endsWith("/sources/new"));
  await chooseFile(page, "Waiting.pdf", makePdf(book(2)));
  await waitForText(page, "Waiting for another source to be read first.");

  await press("Read");
  await press("Next page");
  await expect.poll(pageDrawn, SOON).toBe(2);
  await goTo("1");
  await waitForText(page, "The page numbers aren't known until the book has been read.");
});

test("a page that can't be drawn doesn't stop the ones around it", async () => {
  await chooseFile(page, "Algebra.pdf", makePdf(book(3)));
  await press("Read");
  await expect.poll(pageDrawn, SOON).toBe(1);

  // As when the browser runs out of memory for a drawing.
  await page.evaluate(() => {
    const canvas = HTMLCanvasElement.prototype;
    const original = Object.getOwnPropertyDescriptor(canvas, "getContext")!;
    canvas.getContext = () => {
      Object.defineProperty(canvas, "getContext", original);
      throw new Error("No memory");
    };
  });
  await press("Next page");
  await waitForText(page, "The page couldn't be shown.");
  await press("Next page");
  await expect.poll(pageDrawn, SOON).toBe(3);
  await press("Previous page");
  await waitForText(page, "The page couldn't be shown.");
  await press("Try again");
  await expect.poll(pageDrawn, SOON).toBe(2);
});

test("a page that couldn't be fetched appears by itself once Convex is back", async () => {
  // Pages this heavy are fetched one by one. Every line is on top of the last.
  const heavy = book(4).map(([line]) => Array.from({ length: 3000 }, () => line!));
  await chooseFile(page, "Heavy.pdf", makePdf(heavy));
  await press("Read");
  await expect.poll(pageDrawn, SOON).toBe(1);

  composeOn(SHARED, ["kill", "convex"]);
  try {
    await press("Next page");
    await press("Next page");
    await press("Next page");
    const failed = () => answers.some((answer) => answer.url().includes("/file/") && answer.status() >= 500);
    await expect.poll(failed, SOON).toBe(true);
  } finally {
    // The tests after this one need it too.
    composeOn(SHARED, ["start", "convex"]);
  }

  await expect.poll(pageDrawn, { timeout: 30_000 }).toBe(4);
  // The last in line, so that no other test has to wait for these books.
  await page.locator("nav a[href*='/sources/']").click();
  await waitForText(page, ", 1 chapter", 60_000);
}, 120_000);

/** From now on, only so many more parts of a book's file arrive. */
const holdBackParts = (arriving: number) =>
  page.evaluate((arriving) => {
    const original = window.fetch;
    let left = arriving;
    window.fetch = (url, init) => {
      const range = new Headers(init?.headers).get("Range");
      // Its start is what says how large it is.
      if (!range || range.startsWith("bytes=0-") || left-- > 0) return original(url, init);
      document.body.dataset["partHeld"] = "";
      const { promise, reject } = Promise.withResolvers<Response>();
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
      return promise;
    };
  }, arriving);

// pdf.js throws something else at each of these moments.
test.each([0, 2])("a book that is closed while it loads, after %i more parts, leaves no error", async (arriving) => {
  await chooseFile(page, "Judson.pdf", fs.readFileSync("sample/judson.pdf"));
  const problems: unknown[] = [];
  page.on("pageerror", (error) => problems.push(error));

  await holdBackParts(arriving);
  await press("Read");
  await page.waitForSelector("body[data-part-held]");
  await press("Close the panel");
  // Errors would come a moment later.
  await sleep(1000);
  expect(problems).toEqual([]);
});

test("a book is shown where its worker can't start", async () => {
  await chooseFile(page, "Algebra.pdf", makePdf(book(1)));
  // pdf.js then does the worker's part on the page, with the same file.
  await page.evaluate(() => void Object.defineProperty(window, "Worker", { value: undefined }));
  await press("Read");
  await expect.poll(pageDrawn, SOON).toBe(1);
});
