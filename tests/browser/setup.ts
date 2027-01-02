// Starts the app from its Compose files before the browser tests, and removes it
// and its data afterwards. Nothing in it touches an install on this computer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Browser, install } from "@puppeteer/browsers";
import { PUPPETEER_REVISIONS } from "puppeteer-core/internal/revisions.js";
import type { TestProject } from "vitest/node";
import { composeOn, makeBuild, newApp, removeAll, removeImages } from "./compose";
import type { App } from "./compose";

declare module "vitest" {
  interface ProvidedContext {
    browser: "firefox" | "chrome";
    /** The copy of the app that the tests share. */
    app: App;
    /** Where Chrome is. */
    chrome: string;
  }
}

export async function setup(project: TestProject) {
  // Chrome has no build for Linux on ARM.
  const needsChrome = project.vitest.projects.some(({ name }) => name === "chrome");
  project.provide("chrome", needsChrome ? await findChrome() : "");
  removeAll();
  const app = await newApp("shared");
  project.provide("app", app);
  makeBuild(app);
  composeOn(app, ["up", "-d"]);
  const giveUp = Date.now() + 2 * 60_000;
  while (!(await answers(app.url))) {
    if (Date.now() > giveUp) {
      composeOn(app, ["logs"]);
      throw new Error("The app didn't start within two minutes.");
    }
    await sleep(500);
  }
}

export function teardown() {
  removeAll();
  removeImages();
}

/** The one that is installed, as on GitHub, or else a copy for tests, downloaded once. */
async function findChrome() {
  const installed = "/usr/bin/google-chrome";
  if (fs.existsSync(installed)) return installed;
  const { executablePath } = await install({
    browser: Browser.CHROME,
    buildId: PUPPETEER_REVISIONS.chrome,
    cacheDir: path.join(os.homedir(), ".cache/puppeteer"),
  });
  return executablePath;
}

async function answers(url: string) {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}
