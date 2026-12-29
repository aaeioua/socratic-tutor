import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { finds, judged } from "../fakeModel";
import { makePdf, numberedWords, prose } from "../pdf";
import type { PdfPage } from "../pdf";
import { APP_URL, chooseFile, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;
let asked: string[];

beforeAll(async () => {
  browser = await openBrowser("light", "phone");
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  asked = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto(`${APP_URL}/new`);
  return () => context.close();
});

const SOON = { timeout: 10_000 };
const PANEL = "aside[aria-label='Book and concepts']";
const TEXT = `${PANEL} [aria-label="The page's text"]`;
const QUOTE = "[aria-label='The quoted lines']";
const DRAWN = `${PANEL} [aria-label="The book's page"][aria-busy=false]`;
const LINES = `${PANEL} [aria-label='The cited lines']`;

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const textOf = (selector: string) =>
  page.evaluate((selector) => document.querySelector<HTMLElement>(selector)?.innerText ?? "", selector);
const count = (selector: string) => page.$$eval(selector, (all) => all.length);
const marked = (selector: string) =>
  page.$$eval(`${selector} mark`, (marks) => marks.map((mark) => mark.textContent).join(" ").replaceAll(/\s+/g, " "));
/** Whether the Learner sees it without scrolling. */
const isInView = (selector: string) =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    const bar = document.querySelector("aside h2")?.getBoundingClientRect();
    return box !== undefined && bar !== undefined && box.top > bar.bottom && box.bottom < innerHeight;
  }, selector);

async function openMenu(link: string) {
  await press("button", "Open the menu");
  await press("link", link);
}

test("a Citation opens its lines, then the page's text, then the original", async () => {
  const words = prose(numberedWords(400));
  const cosets = [
    { text: "The left cosets of H in G are all", x: 72, y: 700 },
    { text: "of the same size.", x: 72, y: 712 },
  ];
  const exercise = { text: "12. Prove that every subgroup is normal.", x: 72, y: 745 };
  const hostile = [
    { text: "<script>document.title = 'taken'</script> <img src=https://evil.example/a.png>", x: 72, y: 640 },
    { text: "![a picture](https://evil.example/b.png)", x: 72, y: 660 },
  ];
  await chooseFile(page, "Topology.pdf", makePdf([words, [...words, { text: "A space is compact.", x: 72, y: 700 }]]));
  await waitForText(page, ", 1 chapter");
  await openMenu("Add a source");
  await page.waitForFunction(() => location.pathname.endsWith("/sources/new"));
  await chooseFile(page, "Algebra.pdf", makePdf([words, [...words, ...hostile, ...cosets, exercise], words]));
  await waitForText(page, ", 1 chapter");
  await openMenu("New thread");
  await sendMessage(
    page,
    "Hi",
    [finds({ pages: ["S2 p. 2"] })],
    [
      judged("other"),
      "A long reply, so that the Thread scrolls.\n\n".repeat(30),
      'They match [S2 p. 2 "are all of the same size"].\n\n',
      'Neither [S2 p. 2 "words that are not there"].\n\n',
      'Nor this [S2 p. 2 "12. Prove that every subgroup"].\n\n',
      "It goes on after what it cites. ".repeat(20),
    ],
  );
  await waitForText(page, "Something's wrong with this reply");
  const [first, second, third] = await page.$$("li[aria-label='Tutor'] .markdown button");
  // With room under it for the lines.
  await first!.evaluate((citation) => citation.scrollIntoView({ block: "start" }));
  const place = () => first!.evaluate((citation) => citation.getBoundingClientRect().top);
  const before = await place();

  // The lines, right under it.
  await first!.click();
  await expect.poll(() => marked(QUOTE), SOON).toBe("are all of the same size");
  expect(await textOf(QUOTE)).toMatch(/^Algebra, p\. 2\n/);
  expect(await textOf(QUOTE)).toContain("The left cosets of H in G are all of the same size.");
  expect(await textOf(QUOTE)).not.toContain("word21 ");
  expect(await count(PANEL)).toBe(0);
  expect(Math.abs((await place()) - before)).toBeLessThan(3);
  await first!.click();
  await expect.poll(() => count(QUOTE)).toBe(0);
  expect(Math.abs((await place()) - before)).toBeLessThan(3);

  await second!.click();
  await expect.poll(() => textOf(QUOTE), SOON).toContain("weren't found");
  // The browser itself writes the number of a list's entry.
  await third!.click();
  await expect.poll(() => marked(QUOTE), SOON).toBe("Prove that every subgroup");
  // Near the end of the window, they come into view.
  await first!.evaluate((citation) => citation.scrollIntoView({ block: "end" }));
  await first!.click();
  await expect.poll(() => marked(QUOTE), SOON).toBe("are all of the same size");

  const [lines, view] = await page.evaluate(
    (quote) => [quote, "[data-thread-scroller]"].map((one) => document.querySelector(one)!.getBoundingClientRect().bottom),
    QUOTE,
  );
  expect(lines).toBeLessThanOrEqual(view!);

  // The page's text, at those words.
  await press("button", "Read the page");
  await expect.poll(() => marked(TEXT), SOON).toBe("are all of the same size");
  await expect.poll(() => isInView(`${TEXT} mark`)).toBe(true);
  expect(await textOf(TEXT)).toContain("comes straight from the PDF");
  expect(await textOf(TEXT)).toContain("https://evil.example/b.png");
  const letters = await page.$eval(`${TEXT} mark`, (mark) => Number.parseFloat(getComputedStyle(mark).fontSize));
  expect(letters).toBeGreaterThanOrEqual(16);
  expect(await page.$eval(TEXT, (text) => text.scrollWidth - text.clientWidth)).toBe(0);

  // The original, and back.
  await press("button", "Original");
  await page.waitForSelector(LINES, SOON);
  await expect.poll(() => isInView(`${LINES} > div`), SOON).toBe(true);
  const width = () => page.$eval(DRAWN, (drawn) => drawn.getBoundingClientRect().width);
  const fits = await width();
  await press("button", "Enlarge");
  await expect.poll(width).toBeGreaterThan(fits * 1.9);
  await press("button", "Make smaller");
  await expect.poll(width).toBe(fits);
  await press("button", "Text");
  await expect.poll(() => isInView(`${TEXT} mark`), SOON).toBe(true);

  // Another page, which is there again when the book is opened from the Thread.
  await press("button", "Next page");
  await expect.poll(() => count(`${TEXT} mark`)).toBe(0);
  await page.locator("::-p-aria([role='textbox'][name='Page number'])").fill("1");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.$eval(`${PANEL} input`, (input) => input.value), SOON).toBe("1");
  await expect.poll(() => textOf(TEXT), SOON).toContain("word21 ");
  expect(await textOf(TEXT)).not.toContain("cosets");
  await press("button", "Next page");
  await press("button", "Close the panel");
  await press("button", "Open the book and concepts");
  await expect.poll(() => textOf(TEXT), SOON).toContain("cosets");
  expect(await textOf(`${PANEL} h2`)).toBe("Algebra");

  expect(await page.title()).toBe("Socratic Tutor");
  const fetched = asked.filter((url) => !/^(blob|data):/.test(url));
  expect(fetched.filter((url) => !url.startsWith(`${APP_URL}/`))).toEqual([]);
});

test("the vision model's text takes the place of LiteParse's, and a page that it couldn't read says so", async () => {
  const about = (what: string): PdfPage => [
    { text: `This page is about ${what}.`, x: 72, y: 300 },
    { text: "$a^2$ and $b^2$ make $c^2$", x: 72, y: 330 },
  ];
  // The fake refuses a page that is wider than it is high.
  await chooseFile(page, "Algebra.pdf", makePdf([about("squares"), about("cubes")], { widths: { 1: 900 } }));
  await waitForText(page, ", 1 chapter");
  await press("button", "Read");
  await expect.poll(() => textOf(TEXT), SOON).toContain("comes straight from the PDF");
  expect(await textOf(TEXT)).toContain("squares");

  await press("tab", "Concepts");
  await press("button", "Start Algebra");
  await expect.poll(() => count(PANEL)).toBe(0);
  await press("button", "Open the book and concepts");
  await press("tab", "Book");
  await expect.poll(() => textOf(TEXT), SOON).toContain("and some words around it.");
  expect(await textOf(TEXT)).not.toMatch(/squares|straight from|closely yet/);
  expect(await count(`${TEXT} .katex`)).toBe(1);

  await press("button", "Next page");
  await expect.poll(() => textOf(TEXT), SOON).toContain("couldn't read this page well");
  expect(await textOf(TEXT)).toContain("cubes");
});
