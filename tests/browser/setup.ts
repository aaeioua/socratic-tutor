// Starts the app from its Compose files before the browser tests, and removes it
// and its data afterwards. Nothing in it touches an install on this computer.
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { APP_URL } from "./app";

const files = ["compose.yaml", "compose.override.yaml", "tests/browser/compose.yaml"];

function compose(...args: string[]) {
  const engine = process.env.CONTAINER_ENGINE ?? "podman";
  const chosen = files.flatMap((file) => ["-f", file]);
  execFileSync(engine, ["compose", "-p", "socratic-tutor-test", ...chosen, ...args], {
    stdio: "inherit",
    env: { ...process.env, PORT: new URL(APP_URL).port },
  });
}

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
