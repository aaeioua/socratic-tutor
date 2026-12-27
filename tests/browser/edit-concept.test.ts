import type { Page } from "puppeteer-core";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import { asks, judged } from "../fakeModel";
import { APP_URL, latestReply, openBrowser, sendMessage, SHARED, waitForText } from "./app";
import { composeOn } from "./compose";

beforeAll(() => {
  composeOn(SHARED, ["exec", "-T", "app", "load-sample"]);
});

const PANEL = "aside[aria-label='Book and Concepts']";
const button = (name: string) => `::-p-aria([role='button'][name='${name}'])`;
const box = (name: string) => `::-p-aria([role='textbox'][name='${name}'])`;

/** The sample Project on a device of its own. */
async function openSample(device: "computer" | "phone") {
  const browser = await openBrowser("light", device);
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(APP_URL);
  await page.locator("::-p-aria([role='link'][name='Abstract Algebra (sample)'])").click();
  return page;
}

const panel = (page: Page) => page.$eval(PANEL, (aside) => aside.innerText);

/** Writes in a box in place of what is there, without leaving it. */
async function write(page: Page, name: string, text: string) {
  const element = (await page.waitForSelector(box(name)))!;
  await element.click();
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  await (text === "" ? page.keyboard.press("Backspace") : page.keyboard.type(text));
}

test("a Concept is edited beside its Thread, and each edit can be undone after the page was closed", async () => {
  const page = await openSample("computer");
  await waitForText(page, "9 new Concepts are on your map.");
  await page.locator(button("Left and right cosets 0 of 3 Parts passed")).click();
  await sendMessage(page, "Hi", [judged("other"), "What is a coset?", asks(1, "What is a coset?")]);
  await expect.poll(() => latestReply(page), { timeout: 5000 }).toBe("What is a coset?");
  await waitForText(page, "Just tell me");
  await page.locator(button("Edit this Concept")).click();

  await write(page, "Name", "Shifted subgroups");
  await page.keyboard.press("Enter");
  await waitForText(page, "Renamed. It was “Left and right cosets”.");
  // Above the Thread, at once.
  await page.waitForSelector(button("Shifted subgroups 0 of 3 Parts passed"));

  await write(page, "Name", "");
  await page.keyboard.press("Tab");
  await waitForText(page, "A Concept needs a name.");
  await page.locator(box("Name")).click();
  await page.keyboard.press("Escape");
  expect(await page.$eval(box("Name"), (element) => (element as HTMLTextAreaElement).value)).toBe("Shifted subgroups");

  // Leaving the box by pressing Add saves what is in it, and still adds.
  await write(page, "New Part", "how many there are");
  await write(page, "Part 2", "the same with a plus sign");
  await page.locator(button("Add")).click();
  await waitForText(page, "Part added: “how many there are”.");
  await page.waitForSelector(button("Shifted subgroups 0 of 4 Parts passed"));

  // The question that was open is on this one.
  await page.locator(button("Remove Part 1")).click();
  await waitForText(page, "Part removed: ");
  await expect.poll(() => page.$(button("Just tell me"))).toBeNull();

  await page.locator(button("Shifted subgroups")).click();
  expect(await panel(page)).toMatch(/Parts\s+the same with a plus sign/);
  await page.locator(button("All Concepts")).click();
  await waitForText(page, "Cosets partition the group");
  expect(await panel(page)).toContain("Shifted subgroups");

  await page.reload();
  await page.locator(button("Shifted subgroups 0 of 3 Parts passed")).click();
  await page.locator(button("Edit this Concept")).click();
  for (const next of ["Part added", "Part reworded", "Renamed"]) {
    await page.locator(button("Undo")).click();
    await waitForText(page, next);
  }
  await page.locator(button("Undo")).click();
  await page.waitForSelector(button("Left and right cosets 0 of 3 Parts passed"));
  await expect.poll(() => page.$(button("Undo"))).toBeNull();
});

test("what a Concept needs is found by typing, and loops are dealt with where it was added", async () => {
  const page = await openSample("computer");
  const add = async (typed: string, name: string) => {
    await write(page, "Add a Concept that it needs", typed);
    await page.locator(`ul[aria-label='Concepts found'] ${button(name)}`).click();
  };
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Normal subgroups")).click();
  await page.locator(button("Edit this Concept")).click();
  await write(page, "Add a Concept that it needs", "nowhere");
  await waitForText(page, "No other Concept has that in its name.");
  await add("GROUPS factor", "Factor (quotient) groups");
  await waitForText(page, "Now needs “Factor (quotient) groups”.");
  await waitForText(page, "the app dropped its own link: “Factor (quotient) groups” no longer needs “Normal subgroups”.");

  await page.locator(button("Normal subgroups")).click();
  await page.locator(button("Factor (quotient) groups")).click();
  await page.locator(button("Edit this Concept")).click();
  await add("normal sub", "Normal subgroups");
  await waitForText(page, "“Factor (quotient) groups” needs “Normal subgroups”, which needs “Factor (quotient) groups”.");

  await page.locator(button("Factor (quotient) groups")).click();
  await page.locator(button("All Concepts")).click();
  await page.locator(button("Normal subgroups")).click();
  await page.locator(button("Edit this Concept")).click();
  await page.locator(button("Remove Factor (quotient) groups")).click();
  await waitForText(page, "No longer needs “Factor (quotient) groups”.");
  await page.locator(button("Undo")).click();
  await waitForText(page, "Now needs “Factor (quotient) groups”.");
  await page.locator(button("Undo")).click();
  await expect.poll(() => page.$(button("Undo"))).toBeNull();
  await page.locator(button("Normal subgroups")).click();
  expect(await panel(page)).toMatch(/Leads to[^]*Factor \(quotient\) groups/);
});

test("a Concept is deleted after a question, and brought back from the end of the list", async () => {
  const page = await openSample("computer");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Index of a subgroup")).click();
  await page.locator(button("Edit this Concept")).click();
  await page.locator(button("Delete this Concept")).click();
  await waitForText(page, "You haven't answered anything on it yet.");
  await page.locator(button("Cancel")).click();
  await page.locator(button("Delete this Concept")).click();
  await page.locator(button("Delete Concept")).click();
  await waitForText(page, "8 new Concepts are on your map.");
  // The list is open, not a Concept that is gone.
  await page.locator("::-p-text(1 deleted Concept)").click();
  await expect.poll(() => page.$(button("Index of a subgroup"))).toBeNull();
  await page.locator(button("Bring back Index of a subgroup")).click();
  await waitForText(page, "9 new Concepts are on your map.");
  await page.waitForSelector(button("Index of a subgroup"));
  expect(await panel(page)).not.toContain("deleted Concept");
});

test("a Concept is merged into another once the Learner has seen the result, and the merge is undone", async () => {
  const page = await openSample("computer");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Index of a subgroup")).click();
  await page.locator(button("I know this")).click();
  await page.locator(button("Edit this Concept")).click();
  const choose = async () => {
    await write(page, "Merge another Concept into this one", "partition");
    await page.locator(`ul[aria-label='Concepts found'] ${button("Cosets partition the group")}`).click();
    await waitForText(page, "These are suggestions, which you can change.");
  };
  const partsAfter = () => page.$$eval("ul[aria-label='Parts after the merge'] > li", (all) => all.map((one) => one.innerText.split("\n").at(-1)));
  await choose();
  // The first Parts are taken for the same.
  await expect.poll(partsAfter).toEqual(["On your word", "On your word", "Not asked yet"]);
  expect(await panel(page)).toContain("Learning");

  // The Learner says that they aren't, and thinks better of it.
  await page.locator("::-p-aria([role='combobox'][name='why two overlapping left cosets of H are identical'])").fill("");
  await expect.poll(partsAfter).toEqual(["On your word", "On your word", "Not asked yet", "Not asked yet"]);
  await page.locator(button("Cancel")).click();
  await page.waitForSelector(box("Name"));
  await waitForText(page, "9 new Concepts are on your map.");

  await choose();
  await page.locator(button("Merge")).click();
  await waitForText(page, "Merged with “Cosets partition the group”.");
  await waitForText(page, "8 new Concepts are on your map.");
  await page.waitForSelector(box("Part 3"));
  await expect.poll(() => page.$(box("Part 4"))).toBeNull();

  await page.locator(button("Undo")).click();
  await waitForText(page, "9 new Concepts are on your map.");
  await page.locator(button("Index of a subgroup")).click();
  await page.locator(button("I don't know this")).click();
  await page.locator(button("All Concepts")).click();
  await page.waitForSelector(button("Cosets partition the group"));
});

test("a Concept is split once the Learner has seen both halves, and the split is undone", async () => {
  const page = await openSample("computer");
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(button("Each coset has as many elements as H")).click();
  await page.locator(button("I know this")).click();
  await page.locator(button("Edit this Concept")).click();
  await page.locator(button("Split this Concept")).click();
  await waitForText(page, "Choose at least one Part to move, and leave at least one.");
  const move = (part: string) => page.locator(`::-p-aria([role='checkbox'][name='${part}'])`).click();
  await move("using cancellation to show the map is one-to-one");
  await move("why the bijection means gH and H have equal size");
  await write(page, "Name of the new Concept", "Equal size");
  const after = (label: string) => page.$$eval(`ul[aria-label='${label}'] > li`, (all) => all.map((one) => one.innerText));
  await expect.poll(() => after("Parts that move")).toHaveLength(2);
  expect(await after("Parts that stay")).toHaveLength(1);
  expect((await panel(page)).match(/Mastered/g)).toHaveLength(2);
  await waitForText(page, "9 new Concepts are on your map.");

  await page.locator(button("Split")).click();
  await waitForText(page, "Split. The other Parts went to “Equal size”.");
  await waitForText(page, "10 new Concepts are on your map.");
  await expect.poll(() => page.$(box("Part 2"))).toBeNull();
  await page.locator(button("Undo")).click();
  await waitForText(page, "9 new Concepts are on your map.");
  await page.waitForSelector(box("Part 3"));
  await page.locator(button("Each coset has as many elements as H")).click();
  await page.locator(button("I don't know this")).click();
});

test("on a phone, a long Part takes two lines, and nothing is wider than the screen", async () => {
  const page = await openSample("phone");
  await page.locator(button("Open the book and Concepts")).click();
  await page.locator("::-p-aria([role='tab'][name='Concepts'])").click();
  await page.locator(`${PANEL} ::-p-text(Cosets partition the group)`).click();
  await page.locator(button("Edit this Concept")).click();
  await page.waitForSelector(box("Part 1"));
  await write(page, "New Part", "why any two cosets of a subgroup have the same size");
  const heights = await page.$$eval(`${PANEL} textarea`, (boxes) => boxes.map((one) => [one.clientHeight, one.scrollHeight]));
  for (const [height, needed] of heights) expect(height).toBeGreaterThanOrEqual(needed!);
  expect(heights.at(-1)![0]).toBeGreaterThan(heights[0]![0]! + 10);
  await page.locator(button("Add")).click();
  await waitForText(page, "Part added: ");
  expect(await page.$eval("html", (html) => html.scrollWidth <= html.clientWidth)).toBe(true);
});
