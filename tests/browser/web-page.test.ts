import { setTimeout as sleep } from "node:timers/promises";
import { ConvexClient } from "convex/browser";
import type { Browser, Frame, Page } from "puppeteer-core";
import { afterEach, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { finds, judged } from "../fakeModel";
import { numberedWords } from "../pdf";
import { APP_URL, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;
afterEach(() => browser.close());

const SOON = { timeout: 10_000 };
const VIEW = "aside [role='document'][aria-label='The saved page']";
const QUOTE = "[aria-label='The quoted lines']";
const ORIGIN = "https://maths.example/groups";

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const paragraph = (name: string) => `<p>${numberedWords(250, name).join(" ")}.</p>`;
const maths = (latex: string, inside: string) => `<math data-latex="${latex}">${inside}</math>`;
const PICTURE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='40'%3E%3Crect width='60' height='40'/%3E%3C/svg%3E";

// Everything here is taken out before a page is saved. It is in the file all the same, as if that had failed.
const HOSTILE = `<script>top.document.title = "taken"</script>
<img src="https://evil.example/a.png" alt="A square" onerror="top.document.title = 'taken'">
<img src="x" srcset="https://evil.example/b.png 2x" onerror="top.document.title = 'taken'">
<style>@import "https://evil.example/c.css"; body { background: url(https://evil.example/d.png) }</style>
<link rel="stylesheet" href="https://evil.example/e.css"><p style="background: url(https://evil.example/f.png)">A styled one.</p>
<form action="https://evil.example/g"><input name="secret"><button>Send it</button></form>
<iframe src="https://evil.example/h"></iframe><object data="https://evil.example/i"></object><video src="https://evil.example/j" autoplay></video>
<svg onload="top.document.title = 'taken'"><image href="https://evil.example/k.png"></image></svg>
<math><mtext><img src="https://evil.example/l.png" onerror="top.document.title = 'taken'"></mtext></math>
<meta http-equiv="refresh" content="0; url=https://evil.example/m"><base href="https://evil.example/">
<p><a href="javascript:top.document.title = 'taken'">A script link</a> and <a href="https://evil.example/n?a=1#b" ping="https://evil.example/o">an outside link</a>.</p>`;

const SAVED = `<!doctype html><html lang="en"><head><title>Groups</title><script>top.document.title = "taken"</script></head><body><header><h1>Groups</h1></header>
<section data-piece="1"><h2 data-title="Groups">Groups</h2>${paragraph("group")}</section>
<section data-piece="2">${paragraph("more")}${paragraph("still")}</section>
<section data-piece="3"><h2 data-title="Orders">Orders</h2>
<p>Lagrange says that the <b>order</b> of a <a href="https://maths.example/subgroup">subgroup</a> divides ${maths("|G|", "<mo>|</mo><mi>G</mi><mo>|</mo>")}, and that is all.</p>
<p><img src="${PICTURE}" alt="A rectangle"></p>
<table><tbody><tr><th>Steps</th><td><ol><li>alpha one</li><li>beta two</li></ol></td></tr></tbody></table>${paragraph("order")}</section>
<section data-piece="4"><h2 data-title="Rings">Rings</h2>${paragraph("ring")}${HOSTILE}</section>
<section data-piece="5">${paragraph("last")}</section></body></html>`;

/**
 * Adds a saved page as the Learner's own browser would hand it in: the app itself can't fetch one from a test,
 * since it never connects to this computer.
 */
async function addSaved(html: string) {
  const client = new ConvexClient(`${APP_URL}/convex`);
  try {
    client.setAuth(async () => ((await (await fetch(`${APP_URL}/auth/token`)).json()) as { token: string }).token);
    const { search } = new URL(await client.mutation(api.sources.uploadUrl, {}));
    const sent = await fetch(`${APP_URL}/upload${search}`, { method: "POST", headers: { "Content-Type": "text/html" }, body: html });
    const { storageId: file } = (await sent.json()) as { storageId: Id<"_storage"> };
    const origin = { address: ORIGIN, savedAt: Date.UTC(2026, 4, 4, 12) };
    return await client.mutation(api.projects.create, { file, fileName: "Groups", page: origin });
  } finally {
    await client.close();
  }
}

/** Opens the Project of a saved page, and has the tutor cite it in a long reply. */
async function citedPage(device: "computer" | "phone") {
  const { project, source } = await addSaved(SAVED);
  browser = await openBrowser("light", device);
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const asked: string[] = [];
  // Chrome also tells of those that the page policy has stopped.
  const stopped: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  page.on("requestfailed", (request) => {
    if (/csp/i.test(request.failure()?.errorText ?? "")) stopped.push(request.url());
  });
  await page.goto(`${APP_URL}/projects/${project}/sources/${source}`);
  await waitForText(page, "Web page, ");
  await waitForText(page, "Chapter");
  if (device === "phone") await press("button", "Open the menu");
  await press("link", "New Thread");
  await sendMessage(
    page,
    "Hi",
    [finds({ search: ["Lagrange subgroup divides"] })],
    [
      judged("other"),
      'It divides [p. 3 "the order of a subgroup divides |G|, and"].\n\n',
      'Neither [p. 3 "words that are not there"].\n\n',
      'It has steps [p. 3 "alpha one beta two"].\n\n',
      "It goes on after what it cites. ".repeat(20),
    ],
  );
  await waitForText(page, "Something's wrong with this reply");
  const [first, second, third] = await page.$$("li[aria-label='Tutor'] .markdown button");
  return { asked, stopped, first: first!, second: second!, third: third! };
}

/** The page inside the frame, once the copy is in it. */
async function frame(): Promise<Frame> {
  const element = await page.waitForSelector(`${VIEW} iframe`);
  const inside = await element!.contentFrame();
  await inside.waitForSelector("section");
  return inside;
}

const reads = <T>(read: (inside: Document) => T) =>
  page.evaluate(`(${read.toString()})(document.querySelector("${VIEW} iframe").contentDocument)`) as Promise<T>;
const marked = () => reads((inside) => [...inside.querySelectorAll("mark")].map(({ textContent }) => textContent).join("").replaceAll(/\s+/g, " "));
/** Whether the Learner sees the first element of the copy like this, without scrolling. */
const isInView = (selector: string) =>
  page.evaluate(
    (view, selector) => {
      const outer = document.querySelector(view)!.getBoundingClientRect();
      const frame = document.querySelector<HTMLIFrameElement>(`${view} iframe`)!;
      const box = frame.contentDocument!.querySelector(selector)?.getBoundingClientRect();
      const top = frame.getBoundingClientRect().top + (box?.top ?? Number.NaN);
      return top >= outer.top - 1 && top + box!.height <= outer.bottom;
    },
    VIEW,
    selector,
  );

test("a Citation to a web page opens the saved copy at the words, and nothing in it runs or loads", async () => {
  const { asked, stopped, first, second, third } = await citedPage("computer");
  await first.click();
  const inside = await frame();
  await expect.poll(marked, SOON).toBe("the order of a subgroup divides |G|, and");
  await expect.poll(() => isInView("mark"), SOON).toBe(true);
  // Set as maths and as a picture, in the look of the app.
  expect(await reads((inside) => inside.querySelectorAll("mark math mi").length)).toBe(1);
  expect(await reads((inside) => inside.querySelector("img")!.naturalWidth)).toBe(60);
  expect(await reads((inside) => getComputedStyle(inside.body).fontFamily === getComputedStyle(document.body).fontFamily)).toBe(true);

  await second.click();
  await waitForText(page, "weren't found in this text");
  expect(await marked()).toBe("");

  // The numbers of a list in a table aren't in the words.
  await third.click();
  await expect.poll(marked, SOON).toBe("alpha onebeta two");

  await waitForText(page, "Saved on 4 May 2026 from");
  expect(await page.$eval("aside h2 + p a", (link) => [link.getAttribute("href"), link.getAttribute("rel")])).toEqual([ORIGIN, "noopener noreferrer"]);

  // To a heading, and where they left off once the page was opened again.
  await page.locator("aside select").fill("2");
  await expect.poll(() => isInView("[data-title=Rings]"), SOON).toBe(true);
  await page.$eval(VIEW, (view) => view.scrollBy(0, 200));
  const top = await page.$eval(VIEW, (view) => view.scrollTop);
  // The page takes note once they have stopped.
  await sleep(1000);
  await page.reload();
  await frame();
  await expect.poll(async () => Math.abs((await page.$eval(VIEW, (view) => view.scrollTop)) - top), SOON).toBeLessThan(5);

  // Nothing but words is left of what was meant to do harm.
  const left = await reads((inside) => ({
    text: inside.body.innerText,
    elements: inside.body.querySelectorAll("script, style, link, meta, base, form, input, button, iframe, object, video, svg, [style], [onerror], [srcset], [ping]").length,
    pictures: [...inside.images].map((image) => image.src.slice(0, 11)),
    links: [...inside.querySelectorAll("a")].map((link) => link.href),
  }));
  expect(left.text).toContain("A styled one.");
  expect(left.text).toContain("A script link and an outside link.");
  expect(left.text).not.toMatch(/taken|Send it|evil/);
  expect(left.elements).toBe(0);
  expect(left.pictures.filter((start) => start !== "data:image/" && start !== "")).toEqual([]);
  expect(left.links.filter(Boolean)).toEqual(["https://maths.example/subgroup", "https://evil.example/n?a=1#b"]);
  // And if something were, the frame would neither run it nor load it.
  await page.evaluate((view) => {
    const inside = document.querySelector<HTMLIFrameElement>(`${view} iframe`)!.contentDocument!;
    const script = inside.createElement("script");
    script.textContent = "top.document.title = 'taken'";
    const image = inside.createElement("img");
    image.setAttribute("onerror", "top.document.title = 'taken'");
    image.src = "https://evil.example/p.png";
    const looks = inside.createElement("link");
    Object.assign(looks, { rel: "stylesheet", href: "https://evil.example/q.css" });
    inside.body.append(script, image, looks);
  }, VIEW);
  await sleep(500);
  expect(await page.title()).toBe("Socratic Tutor");

  // A link says where it leads before it leads there.
  const pages = (await browser.pages()).length;
  await (await inside.page().$(VIEW))!.focus();
  const again = await frame();
  await (await again.$("a[href*='evil.example/n']"))!.click();
  await waitForText(page, "https://evil.example/n?a=1#b");
  expect((await browser.pages()).length).toBe(pages);
  expect(await page.$eval("[aria-label='A link in the page'] a", (link) => [link.getAttribute("href"), link.getAttribute("rel"), link.getAttribute("target")])).toEqual([
    "https://evil.example/n?a=1#b",
    "noopener noreferrer",
    "_blank",
  ]);
  await press("button", "Close the link");
  await expect.poll(() => page.$("[aria-label='A link in the page']"), SOON).toBeNull();

  const outside = asked.filter((url) => !/^(?:blob|data|about):/.test(url) && !url.startsWith(`${APP_URL}/`));
  // Only the two that this test has put in were even tried.
  expect(outside.filter((url) => !/\/[pq]\.(?:png|css)$/.test(url))).toEqual([]);
  expect(outside.filter((url) => !stopped.includes(url))).toEqual([]);
});

test("on a phone, a Citation to a web page shows its lines first, then the saved copy", async () => {
  const { first } = await citedPage("phone");
  await first.click();
  await expect.poll(() => page.$$eval(`${QUOTE} mark`, (marks) => marks.length), SOON).toBeGreaterThan(0);
  expect(await page.$eval(QUOTE, (quote) => (quote as HTMLElement).innerText)).toMatch(/^Groups, Orders\n/);

  await press("button", "Read the text");
  await frame();
  await expect.poll(marked, SOON).toBe("the order of a subgroup divides |G|, and");
  await expect.poll(() => isInView("mark"), SOON).toBe(true);
  // Nothing is wider than the screen.
  expect(await reads((inside) => inside.documentElement.scrollWidth - inside.documentElement.clientWidth)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test("an address that can't be added is refused with the reason", async () => {
  browser = await openBrowser();
  page = await browser.newPage();
  await page.goto(`${APP_URL}/new`);
  await page.locator("::-p-aria([role='textbox'][name='Or paste the address of a web page'])").fill("localhost:3000/groups");
  await press("button", "Add the page");
  await waitForText(page, "home network");
  expect(page.url()).toBe(`${APP_URL}/new`);
});
