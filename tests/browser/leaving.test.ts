// What the browser asks before the Learner leaves a page.
import type { Page } from "puppeteer-core";
import { expect, onTestFinished, test } from "vitest";
import { makePdf, prose } from "../pdf";
import { APP_URL, chooseFile, createProject, openBrowser, sendMessage, waitForText } from "./app";

test("a page that was only just opened is reloaded without a question", async () => {
  const { page, asked } = await openPage();
  await page.evaluateOnNewDocument(() => sessionStorage.setItem("unanswered", "yes"));
  await page.goto(APP_URL);
  // Browsers ask only about a page that the Learner has touched.
  await page.locator("::-p-text(Dark)").click();

  await page.reload();
  expect(asked).toEqual([]);
});

test("a book that has just been read is left without a question", async () => {
  const { page, asked } = await openPage();
  await page.goto(`${APP_URL}/new`);
  await chooseFile(page, "Just read.pdf", makePdf([prose(["A", "group", "is", "a", "set."])]));
  await page.evaluate(() => sessionStorage.setItem("unanswered", "yes"));
  await waitForText(page, "1 page, 1 chapter");

  await page.reload();
  expect(asked).toEqual([]);
});

test("leaving while a message isn't saved yet is asked about", async () => {
  const { page, asked } = await openPage();
  await createProject(page, "Leaving");
  await page.evaluate(() => sessionStorage.setItem("unanswered", "yes"));
  await sendMessage(page, "What is a group?");

  await page.reload();
  expect(asked).toEqual(["beforeunload"]);
});

/**
 * A page that can be kept from hearing that the app has done what it asked, as on
 * a slow network, with a list of what the browser asks about it.
 */
async function openPage(): Promise<{ page: Page; asked: string[] }> {
  const browser = await openBrowser();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.evaluateOnNewDocument(() => {
    window.WebSocket = class extends WebSocket {
      override set onmessage(hear: (event: MessageEvent) => void) {
        super.onmessage = (event) => {
          const isAnswer = /"type":"(Mutation|Action)Response"/.test(String(event.data));
          if (!isAnswer || !sessionStorage.getItem("unanswered")) hear(event);
        };
      }
    };
  });
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  return { page, asked };
}
