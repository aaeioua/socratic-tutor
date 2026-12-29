import type { Browser, Page } from "puppeteer-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { judged } from "../fakeModel";
import { createProject, openBrowser, sendMessage, waitForText } from "./app";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await openBrowser();
  page = await browser.newPage();
});
afterAll(() => browser.close());

const button = (name: string) => page.locator(`::-p-aria([role='button'][name='${name}'])`);
const PANEL = "aside[aria-label='Book and Concepts']";
const panel = () => page.$eval(PANEL, (aside) => aside.innerText);

test("what the Learner asked about is added with one press, and taken back with another", async () => {
  await createProject(page, "Offers");
  await sendMessage(page, "What is a lattice?", [judged("asks_fact", { missing: "Lattices" }), "An ordered set."]);
  await waitForText(page, "Lattices isn't on your map.");

  await button("Add Lattices to your map").click();
  await waitForText(page, "Lattices was added to your map.");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await waitForText(page, "From your Threads");

  await button("Undo adding Lattices").click();
  await expect.poll(panel).not.toContain("Lattices");
});

test("a no takes the line away", async () => {
  await sendMessage(page, "And a module?", [judged("asks_fact", { missing: "Modules" }), "Like a vector space."]);
  await button("No, leave out Modules").click();
  await expect.poll(() => page.$("::-p-aria([role='button'][name='Add Modules to your map'])")).toBeNull();
});
