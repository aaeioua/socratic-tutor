// Starts the app from its Compose files before the browser tests, and removes it
// and its data afterwards. Nothing in it touches an install on this computer.
import { setTimeout as sleep } from "node:timers/promises";
import { APP_URL } from "./app";
import { compose } from "./compose";

export async function setup() {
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

async function answers() {
  try {
    return (await fetch(APP_URL)).ok;
  } catch {
    return false;
  }
}
