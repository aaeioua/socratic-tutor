import { setTimeout as sleep } from "node:timers/promises";
import type { Browser, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { finds, judged } from "../fakeModel";
import { numberedWords } from "../pdf";
import { APP_URL, chooseFile, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;
afterEach(() => browser.close());

const SOON = { timeout: 10_000 };
const PANEL = "aside[aria-label='Book and Concepts']";
const TEXT = `${PANEL} [aria-label='The text']`;
const QUOTE = "[aria-label='The quoted lines']";

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const textOf = (selector: string) =>
  page.evaluate((selector) => document.querySelector<HTMLElement>(selector)?.innerText ?? "", selector);
const count = (selector: string) => page.$$eval(selector, (all) => all.length);
const marked = (selector: string) =>
  page.$$eval(`${selector} mark`, (marks) => marks.map((mark) => mark.textContent).join(" ").replaceAll(/\s+/g, " "));
/** Whether the Learner sees the element of the text that has these words, without scrolling. */
const isInView = (selector: string, words = "") =>
  page.evaluate(
    (text, selector, words) => {
      const view = document.querySelector(text)?.getBoundingClientRect();
      const all = [...document.querySelectorAll(`${text} ${selector}`)];
      const box = all.find(({ textContent }) => textContent.includes(words))?.getBoundingClientRect();
      return box !== undefined && view !== undefined && box.top >= view.top - 1 && box.bottom <= view.bottom;
    },
    TEXT,
    selector,
    words,
  );
const goTo = (entry: number) => page.locator(`${PANEL} select`).fill(String(entry));

const paragraph = (name: string) => `${numberedWords(250, name).join(" ")}.`;
const HOSTILE = `<script>document.title = "taken"</script>
<img src="https://evil.example/a.png" alt="A square" onerror="document.title = 'taken'">

![A circle](https://evil.example/b.png) and [a link](javascript:document.title='taken').

<iframe src="https://evil.example/c.html"></iframe><svg onload="document.title = 'taken'"></svg>
<link rel="stylesheet" href="https://evil.example/d.css"><style>@import "https://evil.example/e.css";</style>`;
const NOTES = `# Groups

${paragraph("group")}

${paragraph("more")}

## Orders

Lagrange says that the order of a *subgroup* divides $|G|$, and that is all.

| group | order |
|---|---|
| $S_3$ | 6 |

\`\`\`py
# not a heading
print("order")
\`\`\`

${paragraph("order")}

# Rings

${paragraph("ring")}

${HOSTILE}

### In $\\mathbb{Z}$

${paragraph("first").slice(0, 700)}

### In $\\mathbb{Z}$

${paragraph("last")}
`;

/** Adds the notes, and has the tutor cite them in a long reply. */
async function citedNotes(device: "computer" | "phone") {
  browser = await openBrowser("light", device);
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, "My_notes.md", new TextEncoder().encode(NOTES));
  await waitForText(page, "Markdown, 2 Chapters");
  expect(await textOf("main")).not.toMatch(/\bpages?\b|\bpp?\. /);
  if (device === "phone") await press("button", "Open the menu");
  await press("link", "New Thread");
  await sendMessage(
    page,
    "Hi",
    [finds({ search: ["Lagrange subgroup divides"] })],
    [
      judged("other"),
      'It divides [p. 3 "the order of a subgroup divides"].\n\n',
      'Neither [p. 3 "words that are not there"].\n\n',
      'It ends [p. 3 "order248 order249 order250"].\n\n',
      "It goes on after what it cites. ".repeat(20),
    ],
  );
  await waitForText(page, "Something's wrong with this reply");
  const [first, second, third] = await page.$$("li[aria-label='Tutor'] .markdown button");
  return { asked, first: first!, second: second!, third: third! };
}

test("a Citation to a text opens it at the words, and the Learner reads on from there", async () => {
  const { asked, first, second, third } = await citedNotes("computer");
  expect(await textOf("li[aria-label='Tutor'] .markdown")).toContain("It divides (Orders).");

  await first.click();
  await expect.poll(() => marked(TEXT), SOON).toBe("the order of a subgroup divides");
  await expect.poll(() => isInView("mark")).toBe(true);
  // Typeset, not as it is written.
  expect(await count(`${TEXT} .katex`)).toBe(2);
  expect(await textOf(`${TEXT} td:last-child`)).toBe("6");
  expect(await textOf(`${TEXT} pre`)).toContain("# not a heading");
  expect(await count(`${TEXT} :is(h1, h2, h3)`)).toBe(2);

  await second.click();
  await waitForText(page, "weren't found in this text");
  expect(await count(`${TEXT} mark`)).toBe(0);

  // Farther down in what is open already, and to a heading above the words.
  await goTo(1);
  await expect.poll(() => isInView("h2", "Orders"), SOON).toBe(true);
  await third.click();
  await expect.poll(() => isInView("mark"), SOON).toBe(true);
  expect(await isInView("h2", "Orders")).toBe(false);
  await goTo(1);
  await expect.poll(() => isInView("h2", "Orders"), SOON).toBe(true);

  // Two headings with the same maths.
  await goTo(3);
  await expect.poll(() => isInView("h3:nth-of-type(1)"), SOON).toBe(true);
  await goTo(4);
  await expect.poll(() => isInView("h3:nth-of-type(1)"), SOON).toBe(false);
  expect(await isInView("h3:nth-of-type(2)")).toBe(true);

  // To the headings by the list, and on and back by the buttons.
  await goTo(2);
  await expect.poll(() => isInView("h1", "Rings"), SOON).toBe(true);
  await press("button", "Back in the text");
  await expect.poll(() => isInView("h1", "Groups"), SOON).toBe(true);
  await goTo(1);
  await expect.poll(() => isInView("h2", "Orders"), SOON).toBe(true);
  await press("button", "Read on");
  await expect.poll(() => isInView("h1", "Rings"), SOON).toBe(true);

  // Where they left off, also after the page was opened again.
  await page.$eval(TEXT, (view) => view.scrollTo(0, 400));
  // The page takes note once they have stopped.
  await sleep(1000);
  await page.reload();
  const down = () => page.evaluate((text) => document.querySelector(text)?.scrollTop ?? 0, TEXT);
  await expect.poll(async () => Math.abs((await down()) - 400), SOON).toBeLessThan(5);

  // Nothing in the file has run or was loaded.
  expect(await textOf(TEXT)).toContain("[Picture: A square]");
  expect(await textOf(TEXT)).toContain("[Picture: A circle] and a link.");
  expect(await textOf(TEXT)).not.toContain("evil.example");
  expect(await count(`${TEXT} :is(script, img, iframe, link, style, a)`)).toBe(0);
  expect(await page.title()).toBe("Socratic Tutor");
  const fetched = asked.filter((url) => !/^(blob|data):/.test(url));
  expect(fetched.filter((url) => !url.startsWith(`${APP_URL}/`))).toEqual([]);
});

test("on a phone, a Citation to a text shows its lines first, then the text", async () => {
  const { first } = await citedNotes("phone");
  await first.click();
  await expect.poll(() => marked(QUOTE), SOON).toBe("the order of a subgroup divides");
  expect(await textOf(QUOTE)).toMatch(/^My notes, Orders\n/);
  expect(await count(PANEL)).toBe(0);

  await press("button", "Read the text");
  await expect.poll(() => marked(TEXT), SOON).toBe("the order of a subgroup divides");
  await expect.poll(() => isInView("mark")).toBe(true);
  // Nothing is wider than the screen.
  expect(await page.$eval(TEXT, (text) => text.scrollWidth - text.clientWidth)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test("a file that isn't text is refused before it is sent", async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, "Notes.txt", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13]));
  await waitForText(page, "This file isn't text");
  expect(page.url()).toBe(`${APP_URL}/new`);
});
