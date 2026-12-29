import type { Browser, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { makeEpub } from "../epub";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, openBrowser, waitForText } from "./app";

let browser: Browser;
let page: Page;
afterEach(() => browser.close());

const SOON = { timeout: 10_000 };
const PANEL = "aside[aria-label='Book and concepts']";
const MARKS = `${PANEL} ul[aria-label='Concepts introduced here'] button`;
const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name="${name}"])`).click();

/** Adds a file whose Concepts the fake finds: one on each page, by its first words. Then opens the book beside the Thread. */
async function openedBook(device: "computer" | "phone", name: string, file: Uint8Array) {
  browser = await openBrowser("light", device);
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, name, file);
  await waitForText(page, ", 1 chapter");
  await page.locator("main button[aria-label^='Start ']").click();
  await waitForText(page, "on your map.", 20_000);
  if (device === "phone") await press("button", "Open the book and concepts");
  await press("tab", "Book");
  await page.waitForSelector(MARKS, SOON);
}

/** What the marks are called, and where each is in the window. */
const marks = () =>
  page.$$eval(MARKS, (all) =>
    all.map((one) => {
      const { top, left, right, height } = one.getBoundingClientRect();
      return { name: one.ariaLabel, title: one.title, left, right, height, middle: top + height / 2 };
    }),
  );
const names = async () => (await marks()).map(({ name }) => name);

const LOW = 560;
/** A page whose text begins far down. */
const lowPage = (n: number) => prose(numberedWords(60, `p${n}w`)).map((line) => ({ ...line, y: line.y + LOW - 100 }));

test("a mark beside a PDF's page opens its Concept, and going back leads to the same place", async () => {
  await openedBook("computer", "Algebra.pdf", makePdf([lowPage(1), lowPage(2)]));
  await page.setViewport({ width: 1400, height: 600 });
  await press("button", "Next page");
  await expect.poll(names, SOON).toEqual(["Idea on page 2: Not started"]);
  await page.waitForSelector(`${PANEL} [aria-label="The book's page"][aria-busy=false]`);
  const SCROLLER = `${PANEL} .overflow-y-scroll`;
  await page.$eval(SCROLLER, (one) => one.scrollTo(0, 200));

  const [mark] = await marks();
  expect(mark!.title).toBe(mark!.name);
  const drawn = await page.$eval(`${PANEL} canvas`, (canvas) => {
    const { top, left, width } = canvas.getBoundingClientRect();
    return { top, left, point: width / 612 };
  });
  expect(mark!.right).toBeLessThanOrEqual(drawn.left);
  expect(Math.abs((mark!.middle - drawn.top) / drawn.point - LOW)).toBeLessThan(8);

  await page.locator(MARKS).click();
  await waitForText(page, "Can explain the idea on page 2.");
  await press("button", "I know this");
  await waitForText(page, "Mastered on your own word.");
  await press("button", "The book");
  // It has followed what the Learner said.
  await expect.poll(names, SOON).toEqual(["Idea on page 2: Mastered"]);
  expect(await page.$eval(`${PANEL} input`, (input) => input.value)).toBe("2");
  expect(await page.$eval(SCROLLER, (one) => one.scrollTop)).toBe(200);
  await expect.poll(() => page.evaluate(() => document.activeElement?.ariaLabel)).toBe("Idea on page 2: Mastered");

  // From the keyboard, and back again. Nothing is left to review, which the other tests would see.
  await page.keyboard.press("Enter");
  await press("button", "I don't know this");
  await waitForText(page, "Not started");
  await press("button", "The book");
  await expect.poll(names, SOON).toEqual(["Idea on page 2: Not started"]);
});

test("on a phone, a thumb can press the marks of a page's text and of the original, and Back goes to the book", async () => {
  await openedBook("phone", "Algebra.pdf", makePdf([lowPage(1), lowPage(2)]));
  await press("button", "Next page");
  await expect.poll(names, SOON).toEqual(["Idea on page 2: Not started"]);
  const [inText] = await marks();
  expect(inText!.height).toBeGreaterThanOrEqual(44);
  expect(inText!.left).toBeGreaterThanOrEqual(0);
  expect(inText!.right).toBeLessThanOrEqual(await page.$eval(`${PANEL} [data-piece]`, (one) => one.getBoundingClientRect().left));

  await press("button", "Original");
  await page.waitForSelector(`${PANEL} canvas`, SOON);
  await page.waitForSelector(MARKS, SOON);
  await press("button", "Enlarge");
  await page.locator(MARKS).click();
  await waitForText(page, "Can explain the idea on page 2.");
  await page.goBack();
  // As it was: the original, enlarged.
  await page.waitForSelector(MARKS, { visible: true });
  expect(await page.$eval("[aria-label='Make smaller']", (one) => (one as HTMLButtonElement).disabled)).toBe(false);
  await page.goBack();
  await page.waitForFunction((panel) => !document.querySelector(panel), {}, PANEL);
});

const paragraph = (name: string) => `<p>${numberedWords(250, name).join(" ")}.</p>`;

test("the marks of an EPUB stand beside its page and outside its frame, and one opens its Concept", async () => {
  const body = `<h1>Rings and all of their ideals</h1>${["one", "two", "three"].map(paragraph).join("")}<script>top.document.title = "taken"</script>`;
  await openedBook("computer", "Rings.epub", makeEpub({ title: "Rings", pages: { "a.xhtml": body } }));
  const VIEW = `${PANEL} [role='document']`;
  /** Where the pieces of the page are in the window. The fake quotes the first words of each. */
  const pieces = () =>
    page.$eval(`${PANEL} iframe`, (frame) => {
      const { top, left } = frame.getBoundingClientRect();
      const inside = frame.contentDocument!;
      const boxes = [...inside.querySelectorAll("[data-piece] > :first-child")].map((one) => one.getBoundingClientRect());
      return { left: left + boxes[0]!.left, tops: boxes.map((box) => top + box.top), strange: inside.querySelectorAll("button, script").length };
    });
  const isBeside = async () => {
    const [all, { tops }] = [await marks(), await pieces()];
    return all.length === tops.length && all.every(({ middle }, i) => middle > tops[i]! && middle < tops[i]! + 40);
  };
  await expect.poll(isBeside, SOON).toBe(true);
  const { left, tops, strange } = await pieces();
  expect(tops.length).toBeGreaterThan(1);
  expect(strange).toBe(0);
  for (const { right } of await marks()) expect(right).toBeLessThanOrEqual(left);

  // The lines move when the window gets narrower.
  await page.setViewport({ width: 1200, height: 700 });
  await expect.poll(async () => (await pieces()).tops[1], SOON).not.toBe(tops[1]);
  await expect.poll(isBeside, SOON).toBe(true);

  await page.$eval(VIEW, (one) => one.scrollBy(0, 200));
  const at = await page.$eval(VIEW, (one) => one.scrollTop);
  await page.$$eval(MARKS, (all) => (all[1] as HTMLElement).click());
  await waitForText(page, "Can explain the idea on page 2.");
  await press("button", "The book");
  await page.waitForSelector(MARKS, { visible: true });
  expect(await page.$eval(VIEW, (one) => one.scrollTop)).toBe(at);
  expect(await page.title()).toBe("Socratic Tutor");
});
