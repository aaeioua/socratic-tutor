import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { finds, judged } from "../fakeModel";
import { makePdf, numberedWords, prose } from "../pdf";
import { APP_URL, chooseFile, latestReply, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;
const asked: string[] = [];

beforeAll(async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on("request", (request) => asked.push(request.url()));
});
afterAll(() => browser.close());

const PANEL = "aside[aria-label='Book and concepts']";
const LINES = `${PANEL} [aria-label='The cited lines']`;
const SOON = { timeout: 10_000 };

/** The book in the panel, and the printed number of its page. */
const opened = () =>
  page.$eval(PANEL, (panel) => [panel.querySelector("h2")?.textContent, panel.querySelector("input")?.value]);

/** Where the highlighted lines are, in points on a letter-sized page, and whether the Learner sees them. */
function highlighted() {
  return page.evaluate((lines) => {
    const all = document.querySelector(lines);
    if (!all) return [];
    const drawn = all.parentElement!.querySelector("canvas")!.getBoundingClientRect();
    return [...all.children].map((line) => {
      const box = line.getBoundingClientRect();
      const inPoints = (y: number) => Math.round(((y - drawn.top) / drawn.height) * 792);
      return {
        left: Math.round(((box.left - drawn.left) / drawn.width) * 612),
        top: inPoints(box.top),
        bottom: inPoints(box.bottom),
        isSeen: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("aside") instanceof HTMLElement,
      };
    });
  }, LINES);
}

test("pressing a Citation opens the right book at the page, with the cited lines highlighted", async () => {
  // So low that the panel has to scroll to what is cited at the end of a page.
  await page.setViewport({ width: 1400, height: 600 });
  const words = prose(numberedWords(40));
  const cosets = [
    { text: "The left cosets of H in G are all", x: 100, y: 700 },
    { text: "of the same size.", x: 100, y: 712 },
  ];
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, "Algebra.pdf", makePdf([words, [...words, ...cosets]]));
  await waitForText(page, ", 1 chapter");
  await page.locator("::-p-aria([role='link'][name='Add a source'])").click();
  await page.waitForFunction(() => location.pathname.endsWith("/sources/new"));
  const compact = { text: "A space is compact if each cover is finite", x: 200, y: 300 };
  await chooseFile(page, "Topology.pdf", makePdf([words, [...words, compact]]));
  await waitForText(page, ", 1 chapter");
  await page.locator("::-p-aria([role='link'][name='New thread'])").click();

  await sendMessage(
    page,
    "Hi",
    [finds({ pages: ["S1 p. 2", "S2 p. 2"] })],
    [
      judged("other"),
      "A long reply, so that the Thread scrolls.\n\n".repeat(30),
      'They match [S1 p. 2 "are all of the same size"]. It is compact [S2 p. 2 "compact if each cover"].',
      ' Neither [S1 p. 2 "words that are not there"].\n\n',
      "It goes on after what it cites, over more lines if the Thread is narrow. ".repeat(8),
    ],
  );
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("Neither (p. 2)."), SOON);
  await waitForText(page, "Something's wrong with this reply");
  const [first, second, third] = await page.$$("li[aria-label='Tutor'] .markdown button");
  await page.locator("::-p-aria([role='button'][name='Close the panel'])").click();
  // Away from its end, where a Thread stays by itself.
  await first!.evaluate((citation) => citation.scrollIntoView({ block: "center" }));
  const place = () => first!.evaluate((citation) => citation.getBoundingClientRect().top);
  const before = await place();

  await first!.click();
  await expect.poll(highlighted, SOON).toMatchObject(cosets.map(({ x }) => ({ left: x, isSeen: true })));
  expect(await opened()).toEqual(["Algebra", "2"]);
  for (const [i, { top, bottom }] of (await highlighted()).entries()) {
    const foot = cosets[i]!.y;
    expect(top).toBeGreaterThan(foot - 12);
    expect(top).toBeLessThan(foot - 5);
    expect(bottom).toBeGreaterThanOrEqual(foot);
    expect(bottom).toBeLessThan(foot + 5);
  }
  // The Thread is narrower now, but still where the Learner was reading.
  expect(Math.abs((await place()) - before)).toBeLessThan(30);

  await second!.click();
  await expect.poll(highlighted, SOON).toMatchObject([{ left: compact.x, isSeen: true }]);
  expect(await opened()).toEqual(["Topology", "2"]);

  await third!.click();
  await expect.poll(opened, SOON).toEqual(["Algebra", "2"]);
  await page.waitForSelector(`${PANEL} [aria-label="The book's page"][aria-busy=false]`);
  expect(await highlighted()).toEqual([]);

  const reloaded = await page.reload();
  expect(reloaded?.headers()["content-security-policy"]).toContain("default-src 'none'");
  const fetched = asked.filter((url) => !/^(blob|data):/.test(url));
  expect(fetched).toContainEqual(expect.stringContaining("/file/"));
  expect(fetched.filter((url) => !url.startsWith(`${APP_URL}/`))).toEqual([]);
});
