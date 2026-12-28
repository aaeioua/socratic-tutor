import { setTimeout as sleep } from "node:timers/promises";
import type { Browser, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { makeEpub, PNG } from "../epub";
import { finds, judged } from "../fakeModel";
import { numberedWords } from "../pdf";
import { APP_URL, chooseFile, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;
afterEach(() => browser.close());

const SOON = { timeout: 10_000 };
const VIEW = `aside [role='document'][aria-label="The book's page"]`;
const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name="${name}"])`).click();
const paragraph = (name: string) => `<p>${numberedWords(250, name).join(" ")}.</p>`;

const book = (title: string) =>
  makeEpub({
    title,
    pages: {
      "one.xhtml": `<h1>Groups</h1><p>See <a href="two.xhtml#ideals">ideals</a> or <a href="https://maths.example/a">the web</a>.</p>${paragraph("group")}`,
      "two.xhtml": `<h1>Rings</h1>${paragraph("ring")}${paragraph("more")}<h2 id="ideals">Ideals</h2>
        <p>Lagrange says that the <b>order</b> of a subgroup divides <m:math><m:mfrac><m:mi>n</m:mi><m:mn>2</m:mn></m:mfrac></m:math>, and that is all.</p>
        <p><img src="square.png" alt="A square"/><img src="https://evil.example/a.png" alt="A circle"/></p>
        <table><tr><th>Name</th><td>Z</td></tr></table>
        <script>top.document.title = "taken"</script><p onclick="top.document.title = 'taken'">Still here.</p>${paragraph("ideal")}${paragraph("last")}`,
      "three.xhtml": "<h1>Fields</h1><p>The last page.</p>",
    },
    contents: [["Groups", "one.xhtml"], ["Rings", "two.xhtml", [["Ideals", "two.xhtml#ideals"]]], ["Fields", "three.xhtml"]],
    files: { "OPS/square.png": PNG },
  });

/** Adds the book, and has the tutor cite its second page in a Thread. */
async function citedBook(device: "computer" | "phone", system: "light" | "dark" = "light") {
  browser = await openBrowser(system, device);
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, "file_1.epub", book("Algebra Made Easy"));
  await waitForText(page, "EPUB, 3 Chapters");
  if (device === "phone") await press("button", "Open the menu");
  await press("link", "New Thread");
  await sendMessage(page, "Hi", [finds({ search: ["Lagrange subgroup divides"] })], [judged("other"), 'It divides [p. 3 "order of a subgroup divides $\\\\frac{n}{2}$, and"].\n\n', "It goes on. ".repeat(20)]);
  const cited = await page.waitForSelector("li[aria-label='Tutor'] .markdown button", SOON);
  await waitForText(page, "It goes on.");
  return { asked, cited: cited! };
}

const reads = <T>(read: (inside: Document) => T) =>
  page.evaluate(`(${read.toString()})(document.querySelector(${JSON.stringify(`${VIEW} iframe`)})?.contentDocument ?? document.implementation.createHTMLDocument())`) as Promise<T>;
const text = () => reads((inside) => (inside.body.textContent ?? "").replaceAll(/\s+/g, " "));
const marked = () => reads((inside) => [...inside.querySelectorAll("mark")].map(({ textContent }) => textContent).join("").replaceAll(/\s+/g, " "));
/** How far the top of the first such element of the page is below the top of the view. */
const topOf = (selector: string) =>
  page.evaluate(
    (view, selector) => {
      const frame = document.querySelector<HTMLIFrameElement>(`${view} iframe`);
      const box = frame?.contentDocument?.querySelector(selector)?.getBoundingClientRect();
      return box ? box.top + frame!.getBoundingClientRect().top - document.querySelector(view)!.getBoundingClientRect().top : Number.NaN;
    },
    VIEW,
    selector,
  );

test("a Citation to an EPUB opens the book's page at the words, and nothing in it runs or loads", async () => {
  const { asked, cited } = await citedBook("computer");
  await cited.click();
  await expect.poll(marked, SOON).toBe("order of a subgroup divides n2, and");
  expect(await topOf("mark")).toBeGreaterThanOrEqual(0);
  expect(await topOf("mark")).toBeLessThan(600);
  expect(await reads((inside) => [...inside.images].map((image) => image.naturalWidth))).toEqual([1]);
  expect(await reads((inside) => inside.querySelectorAll("mark mfrac, td").length)).toBe(2);
  expect(await text()).toContain("[Picture: A circle]");
  expect(await reads((inside) => inside.body.querySelectorAll("script, [onclick]").length)).toBe(0);
  expect(await page.title()).toBe("Socratic Tutor");
  expect(asked.filter((url) => !/^(?:blob|data|about):/.test(url) && !url.startsWith(`${APP_URL}/`))).toEqual([]);
});

test("the Learner goes on in the book, follows a link in it, and comes back to where they left off", async () => {
  await citedBook("computer");
  await expect.poll(text, SOON).toContain("See ideals or the web");

  await (await page.$(`${VIEW} iframe`))!.contentFrame().then(async (inside) => (await inside.$("a[data-to]"))!.click());
  await expect.poll(() => topOf("h2"), SOON).toBeLessThan(5);
  expect(Math.abs(await topOf("h2"))).toBeLessThan(5);
  await press("button", "Back to where the link was");
  await expect.poll(text, SOON).toContain("See ideals or the web");
  expect(await page.$("[aria-label='Back to where the link was']")).toBeNull();

  // One to the web says first where it leads.
  await (await page.$(`${VIEW} iframe`))!.contentFrame().then(async (inside) => (await inside.$("a[href^=https]"))!.click());
  await waitForText(page, "https://maths.example/a");

  await press("button", "Next page of the book");
  await expect.poll(text, SOON).toContain("Lagrange");
  await press("button", "Next page of the book");
  await expect.poll(text, SOON).toContain("The last page.");
  expect(await page.$eval("[aria-label='Next page of the book']", (button) => (button as HTMLButtonElement).disabled)).toBe(true);

  // To a heading, and to the same place once the app was opened again.
  await page.locator("aside select").fill("2");
  await expect.poll(() => topOf("h2"), SOON).toBeLessThan(5);
  await page.$eval(VIEW, (view) => view.scrollBy(0, 150));
  const top = await topOf("h2");
  // The page takes note once they have stopped.
  await sleep(1000);
  await page.reload();
  await expect.poll(async () => Math.abs((await topOf("h2")) - top), SOON).toBeLessThan(5);
});

test("on a phone in the dark, a Citation to an EPUB shows its lines first, then the book's page", async () => {
  const { cited } = await citedBook("phone", "dark");
  await cited.click();
  await waitForText(page, "Algebra Made Easy, Ideals");
  await press("button", "Read the text");
  await expect.poll(marked, SOON).toBe("order of a subgroup divides n2, and");
  // Nothing is wider than the screen, and the letters are light.
  expect(await reads((inside) => inside.documentElement.scrollWidth - inside.documentElement.clientWidth)).toBe(0);
  expect(await reads((inside) => getComputedStyle(inside.body).color)).toBe(await page.evaluate(() => getComputedStyle(document.body).color));
});

test("a file that only has the name of an EPUB is refused before it is sent", async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  await page.goto(`${APP_URL}/new`);
  await (await page.waitForSelector("main input[type=file]"))!.evaluate((element) => {
    const files = new DataTransfer();
    files.items.add(new File(["Only some notes."], "Notes.epub"));
    element.files = files.files;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await waitForText(page, "This file isn't an EPUB");
  expect(page.url()).toBe(`${APP_URL}/new`);
});
