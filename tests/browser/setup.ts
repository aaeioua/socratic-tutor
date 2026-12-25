// Starts the app from its Compose files before the browser tests, and removes it
// and its data afterwards. Nothing in it touches an install on this computer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Browser, install } from "@puppeteer/browsers";
import { PUPPETEER_REVISIONS } from "puppeteer-core/internal/revisions.js";
import type { TestProject } from "vitest/node";
import { APP_URL } from "./app";
import { compose } from "./compose";

declare module "vitest" {
  interface ProvidedContext {
    browser: "firefox" | "chrome";
    /** Where Chrome is. */
    chrome: string;
  }
}

export async function setup(project: TestProject) {
  project.provide("chrome", await findChrome());
  compose("down", "-v");
  compose("up", "-d", "--build");
  const giveUp = Date.now() + 2 * 60_000;
  while (!(await answers())) {
    if (Date.now() > giveUp) {
      compose("logs");
      throw new Error("The app didn't start within two minutes.");
    }
    await sleep(500);
  }
}

export function teardown() {
  compose("down", "-v");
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

async function answers() {
  try {
    return (await fetch(APP_URL)).ok;
  } catch {
    return false;
  }
}
