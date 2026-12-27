import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, ElementHandle, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { jpegSize } from "../fakeModel";
import { createProject, latestReply, openBrowser, waitForText } from "./app";

const MESSAGE = "::-p-aria([role='textbox'][name='Your message'])";
const PHOTOS = "ul[aria-label='Photos to send']";
const SECRET = "taken at home";
const SOON = { timeout: 10_000 };

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-"));
const browsers: Partial<Record<"computer" | "phone", Browser>> = {};
let page: Page;

beforeAll(async () => {
  browsers.computer = await openBrowser();
  browsers.phone = await openBrowser("light", "phone");
}, 60_000);
afterAll(async () => {
  await Promise.all(Object.values(browsers).map((browser) => browser.close()));
  fs.rmSync(folder, { recursive: true });
});

async function open(device: "computer" | "phone") {
  page = await browsers[device]!.newPage();
  await createProject(page, "Algebra");
}

const press = (role: string, name: string) => page.locator(`::-p-aria([role='${role}'][name='${name}'])`).click();
const inBox = () => page.$$eval(`${PHOTOS} > li`, (all) => all.length);

/** What a camera held upright writes: a picture on its side, red at what is its top, with a note of how to turn it and more. */
async function cameraPhoto(width: number, height: number) {
  const base64 = await page.evaluate(
    (width, height) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#f00";
      context.fillRect(0, 0, width / 4, height);
      return canvas.toDataURL("image/jpeg").split(",")[1]!;
    },
    width,
    height,
  );
  const picture = Buffer.from(base64, "base64");
  // One entry: the orientation (0x0112) is 6, "turn it to the right".
  const notes = Buffer.concat([
    Buffer.from("Exif\0\0II*\0\u0008\0\0\0\u0001\0\u0012\u0001\u0003\0\u0001\0\0\0\u0006\0\0\0\0\0\0\0", "latin1"),
    Buffer.from(SECRET),
  ]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(notes.length + 2, 2);
  return Buffer.concat([picture.subarray(0, 2), head, notes, picture.subarray(2)]);
}

async function add(files: Record<string, Uint8Array>) {
  const paths = Object.entries(files).map(([name, content]) => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, content);
    return file;
  });
  const input = (await page.waitForSelector("main input[type=file][multiple]")) as ElementHandle<HTMLInputElement>;
  await input.uploadFile(...paths);
}

/** The photo with the message, as the page got it from the app. */
const sentPhoto = async () => {
  const image = (await page.waitForSelector("li[aria-label='You'] ul[aria-label='Photos'] img", SOON)) as ElementHandle<HTMLImageElement>;
  const { type, base64, isDrawn } = await image.evaluate(async (image) => {
    await image.decode();
    const answer = await fetch(image.src);
    const bytes = await answer.bytes();
    return {
      type: answer.headers.get("content-type"),
      base64: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")),
      isDrawn: image.naturalWidth > 0,
    };
  });
  return { type, isDrawn, size: jpegSize(base64), content: Buffer.from(base64, "base64").toString("latin1") };
};

test("the Learner adds a photo, corrects a line and sends it, and the photo stays with the message", async () => {
  await open("computer");
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/content.security.policy/i.test(message.text())) refused.push(message.text());
  });
  await page.locator(MESSAGE).fill("Is this right?");
  // On its side, so 2,000 wide and 3,000 high.
  await add({ "work.jpg": await cameraPhoto(3000, 2000) });
  await press("button", "Read the photo");
  await page.waitForSelector(`${PHOTOS} ol .katex`, SOON);
  // Behind the gap, which is in the formula of the second line.
  expect(await page.$$eval(`${PHOTOS} ol > li`, (all) => all.map((one) => one.querySelectorAll(".colorbox").length))).toEqual([0, 1]);

  await page.locator(`${PHOTOS} ol > li:nth-child(2) button`).click();
  await page.locator(`${PHOTOS} textarea`).fill("so $x = 3$");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.$$eval(`${PHOTOS} ol button`, (all) => all.map((one) => one.ariaLabel))).toEqual([
    "Edit line 1: From $x^2 = 9$",
    "Edit line 2: so $x = 3$",
  ]);
  // Nothing was sent by that.
  expect(await page.$("li[aria-label='You']")).toBeNull();

  await press("button", "Send");
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Go on."), SOON);
  await page.reload();
  const { type, isDrawn, size, content } = await sentPhoto();
  expect({ type, isDrawn, size }).toEqual({ type: "image/jpeg", isDrawn: true, size: { width: 1000, height: 1500 } });
  expect(content).not.toMatch(new RegExp(`Exif|${SECRET}`));
  const top = await page.$eval("li[aria-label='You'] img", (image) => {
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(100, 20, 1, 1).data];
  });
  expect(top[0]).toBeGreaterThan(200);
  expect(top[1]).toBeLessThan(60);
  expect(await page.$eval("li[aria-label='You'] .markdown", (text) => text.textContent)).toMatch(/^Is this right\?.*x=3/s);

  await press("button", "Edit");
  await page.locator("::-p-aria([role='textbox'][name='Edit your message'])").fill("It is 3.");
  await press("button", "Replace");
  await waitForText(page, "It is 3.");
  expect((await sentPhoto()).isDrawn).toBe(true);
  expect(refused).toEqual([]);
}, 60_000);

test("on a phone, what can't be used is refused with the reason, and the rest stays through a failure and a page that is dropped", async () => {
  await open("phone");
  await add({ "notes.txt": Buffer.from("Some notes") });
  await waitForText(page, "“notes.txt” isn't a photo.");
  await add({ "broken.jpg": Buffer.from("Not a picture") });
  await waitForText(page, "“broken.jpg” can't be opened.");
  expect(await inBox()).toBe(0);

  await add({ "square.jpg": await cameraPhoto(300, 300) });
  await press("button", "Read the photo");
  await waitForText(page, "Claude is busy or out of order.");
  expect(await inBox()).toBe(1);
  await page.locator("::-p-aria([role='button'][name='Try again'])").wait();
  await press("button", "Take out photo 1");
  await expect.poll(inBox).toBe(0);

  // Lying down, once it is turned.
  await add({ "good.jpg": await cameraPhoto(400, 300), "empty.jpg": await cameraPhoto(300, 400) });
  await press("button", "Read the photos");
  await waitForText(page, "Nothing in this photo could be read.");
  const isOff = () => page.$eval("form button[type=submit]", (button) => button.disabled);
  expect(await isOff()).toBe(true);
  await press("button", "Take out photo 2");
  await expect.poll(isOff).toBe(false);

  // Pressing another line opens that one, although the first was emptied.
  await page.locator(`${PHOTOS} ol > li:nth-child(1) button`).click();
  await page.waitForSelector(`${PHOTOS} textarea`);
  // With its keys, because `fill` tells the page nothing when it empties a box.
  await page.keyboard.press("End");
  for (let n = "From $x^2 = 9$".length; n > 0; n--) await page.keyboard.press("Backspace");
  expect(await page.$eval(`${PHOTOS} textarea`, (box) => box.value)).toBe("");
  await page.locator(`${PHOTOS} ol > li:nth-child(2) button`).click();
  await expect.poll(() => page.$eval(`${PHOTOS} textarea`, (box) => box.value)).toBe("so $x = [?]$");

  await page.locator(MESSAGE).fill("My work:");
  await press("button", "Add photos");
  await page.locator("::-p-aria([role='menuitem'][name='Take a photo'])").wait();
  await press("menuitem", "Take a photo");
  await page.reload();
  await page.waitForSelector(`${PHOTOS} ol .katex`, SOON);
  expect(await page.$eval("form textarea", (box) => box.value)).toBe("My work:");

  // The photo is above its text, and nothing is wider than the phone.
  const [photo, text] = await page.$$eval(`${PHOTOS} img, ${PHOTOS} ol`, (all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
  expect(photo!.bottom).toBeLessThanOrEqual(text!.top);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await press("button", "Enlarge photo 1");
  await page.waitForSelector("[role=dialog] img");
  await page.evaluate(() => history.back());
  await expect.poll(() => page.$("[role=dialog]")).toBeNull();
  await press("button", "Send");
  await vi.waitFor(async () => expect(await latestReply(page)).toBe("Go on."), SOON);
  expect((await sentPhoto()).isDrawn).toBe(true);
  expect(await page.$eval("li[aria-label='You'] .markdown", (text) => text.textContent)).not.toContain("From");
}, 60_000);
