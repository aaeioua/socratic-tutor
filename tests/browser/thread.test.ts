import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { APP_URL, createProject, latestReply, openBrowser, sendMessage } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
});
afterAll(() => browser.close());

beforeEach(async () => {
  const context = await browser.createBrowserContext();
  page = await context.newPage();
  await createProject(page, "Algebra");
  return () => context.close();
});

test("a reply appears as it is written, and carries on when the page closes", async () => {
  await sendMessage(page, "Teach me about groups", ["What do ", 2000, "you know ", 2000, "already?"]);

  await vi.waitFor(async () => expect(await latestReply(page)).toBe("What do"), 5000);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("What do you know"), 5000);

  const project = page.url().replace(/\/threads\/.*/, "");
  await page.goto("about:blank");
  await new Promise((resolve) => void setTimeout(resolve, 2500));
  await page.goto(project);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("What do you know already?"), 5000);
});

test("maths is typeset and code is shown as code, in both sides' messages", async () => {
  const text = [
    String.raw`Take $a^2$ and \(b_1\). It costs $5 for me and $10 for you.`,
    String.raw`\[ \frac{a}{b} \]`,
    "```python\nprint('$x$')\n```",
  ].join("\n\n");
  await sendMessage(page, text, [text]);
  await vi.waitFor(async () => expect(await latestReply(page)).toContain("print"), 5000);

  const shown = await page.$$eval("li[aria-label='You'], li[aria-label='Tutor']", (messages) =>
    messages.map((message) => ({
      formulas: message.querySelectorAll(".katex").length,
      onOwnLine: message.querySelectorAll(".katex-display").length,
      code: message.querySelector("pre code")?.textContent,
    })),
  );
  const expected = { formulas: 3, onOwnLine: 1, code: "print('$x$')\n" };
  expect(shown).toEqual([expected, expected]);
});

test("a hostile reply gets nothing out, and its link opens only when pressed", async () => {
  // Stands for a server of the attacker's. The app has no business with it.
  const got: string[] = [];
  const outside = http.createServer((req, res) => {
    got.push(req.url!);
    res.end("outside");
  });
  await new Promise<void>((resolve) => void outside.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  let scripted = false;
  await page.exposeFunction("hostileScriptRan", () => (scripted = true));

  try {
    await sendMessage(page, "Hello", [
      `![picture](${address}/picture?secret)\n\n`,
      `<img src="${address}/html"><script>hostileScriptRan()</script>\n\n`,
      `<iframe src="${address}/frame"></iframe>\n\n`,
      `<style>@import "${address}/style";</style>\n\n`,
      `$\\includegraphics{${address}/tex}$ $\\href{${address}/href}{x}$\n\n`,
      "[Run](javascript:hostileScriptRan())\n\n",
      `[Your bank](${address}/link)\n\nThe end.`,
    ]);
    await vi.waitFor(async () => expect(await latestReply(page)).toContain("The end."), 5000);
    // Long enough for anything that loads by itself.
    await new Promise((resolve) => void setTimeout(resolve, 1000));

    expect(got).toEqual([]);
    expect(scripted).toBe(false);
    expect(await latestReply(page)).toContain(`Your bank ${address}/link`);
    const links = await page.$$eval("li[aria-label='Tutor'] a", (all) => all.map((a) => a.href));
    expect(links).toEqual([`${address}/link`]);

    // Pressing it does reach the server, so the silence before meant something.
    await page.locator("li[aria-label='Tutor'] a").click();
    await vi.waitFor(() => expect(got).toContain("/link"), 5000);
    expect(page.url()).toContain(APP_URL);
  } finally {
    outside.close();
  }
});

test("a Project lists its Threads and opens on the last one", async () => {
  await sendMessage(page, "Groups", ["About groups."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("About groups."), 5000);
  await page.locator("::-p-aria([role='link'][name='New thread'])").click();
  await vi.waitFor(() => expect(page.url()).toMatch(/\/new$/), 5000);
  await sendMessage(page, "Rings", ["About rings."]);
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("About rings."), 5000);

  await page.goto(page.url().replace(/\/threads\/.*/, ""));

  await vi.waitFor(async () => expect(await latestReply(page)).toBe("About rings."), 5000);
  await page.locator("::-p-aria([role='link'][name='Groups'])").click();
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("About groups."), 5000);
});

test("a Thread gets a new name in the list, which Undo takes back and Escape gives up", async () => {
  await sendMessage(page, "Groups");
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Go on."), 5000);
  const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
  const titles = () => page.$$eval("aside a[href*='/threads/']", (links) => links.map((link) => (link as HTMLElement).innerText));
  const type = async (name: string) => {
    await press("button", "Rename or delete Groups");
    await press("menuitem", "Rename");
    // Its text is chosen by then, so typing replaces it.
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Name of the thread");
    await page.keyboard.type(name);
  };

  await type("Group theory");
  await page.keyboard.press("Enter");
  await expect.poll(titles).toEqual(["Group theory"]);
  await press("button", "Undo");
  await expect.poll(titles).toEqual(["Groups"]);

  await type("Not this");
  await page.keyboard.press("Escape");
  await expect.poll(titles).toEqual(["Groups"]);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Rename or delete Groups");
});
