import { execFileSync } from "node:child_process";
import type { StdioOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP_URL } from "./app";

const files = ["compose.yaml", "compose.override.yaml", "tests/browser/compose.yaml"];

/**
 * A copy of the app for tests: its name in Compose, its address, where it keeps its Backups,
 * and the folder with the tables and conversions of a later version, if it is one.
 */
export type App = { project: string; url: string; backups: string; version?: string };

export const appNamed = (project: string, url: string): App => ({
  project,
  url,
  backups: path.join(os.tmpdir(), `${project}-backups`),
});

/** The one that the tests share. */
export const SHARED = appNamed("socratic-tutor-test", APP_URL);

/** Removes a copy of the app with all its data. */
export function remove(app: App) {
  composeOn(app, ["down", "-v"]);
  fs.rmSync(app.backups, { recursive: true, force: true });
}

/** Runs Compose on the copy that the tests share. */
export function compose(...args: string[]) {
  composeOn(SHARED, args);
}

/** Runs Compose on a copy of the app, and returns what it prints if that isn't shown. */
export function composeOn(app: App, args: string[], stdio: StdioOptions = "inherit") {
  // Or Docker would make it, and it would belong to root.
  fs.mkdirSync(app.backups, { recursive: true });
  const engine = process.env.CONTAINER_ENGINE ?? "podman";
  const chosen = [...files, ...(app.version ? ["tests/install/version.yaml"] : [])].flatMap((file) => ["-f", file]);
  return execFileSync(engine, ["compose", "-p", app.project, ...chosen, ...args], {
    stdio,
    encoding: "utf8",
    env: { ...process.env, PORT: new URL(app.url).port, TEST_BACKUPS: app.backups, TEST_VERSION: app.version },
  });
}
