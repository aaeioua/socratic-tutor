import { execFileSync } from "node:child_process";
import type { StdioOptions } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

// The same for every run in this checkout, so that a run can remove what a broken one left.
const NAME = `socratic-tutor-test-${createHash("sha256").update(process.cwd()).digest("hex").slice(0, 8)}`;

/** The build that the copies in this checkout run. */
export const IMAGE = `localhost/${NAME.replace("-test-", ":test-")}`;

/** What runs the copies. */
export const ENGINE = process.env.CONTAINER_ENGINE ?? "podman";

const files = ["compose.yaml", "compose.override.yaml", "tests/browser/compose.yaml"];

/**
 * A copy of the app for tests: its name in Compose, its address, where it keeps its Backups,
 * the folder with the tables and conversions of a later version, if it is one, its
 * password, if it has one, what it has for LISTEN, if anything, and its Convex with the number of
 * that, if it has another than compose.yaml.
 */
export type App = { project: string; url: string; backups: string; version?: string; password?: string; listen?: string; convex?: { image: string; number: number } };

const COPIES = ["shared", "empty", "update", "new", "convex"] as const;

const projectOf = (copy: (typeof COPIES)[number]) => `${NAME}-${copy}`;

const backupsOf = (project: string) => path.join(os.tmpdir(), `${project}-backups`);

/** One of this checkout's copies, on a port that is free now. */
export async function newApp(copy: (typeof COPIES)[number]): Promise<App> {
  const project = projectOf(copy);
  return { project, url: `http://localhost:${await freePort()}`, backups: backupsOf(project) };
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer().on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("No free port."));
      });
    });
  });
}

/** Removes a copy of the app with all its data. */
export function remove(app: Pick<App, "project" | "backups">) {
  composeOn(app, ["down", "-v"]);
  fs.rmSync(app.backups, { recursive: true, force: true });
}

/** Removes every copy of this checkout, also what a run that broke off has left. */
export function removeAll() {
  for (const project of COPIES.map(projectOf)) remove({ project, backups: backupsOf(project) });
}

/** Removes this checkout's build, over 1 GB, but not the layers that make the next one quick. */
export function removeImage() {
  const id = execFileSync(ENGINE, ["images", "-q", IMAGE], { encoding: "utf8" }).trim();
  if (id) execFileSync(ENGINE, ["image", "rm", "--no-prune", IMAGE], { stdio: "inherit" });
}

/** Runs Compose on a copy of the app, and returns what it prints if that isn't shown. */
export function composeOn(app: Pick<App, "project" | "backups"> & Partial<App>, args: string[], stdio: StdioOptions = "inherit") {
  // Or Docker would make it, and it would belong to root.
  fs.mkdirSync(app.backups, { recursive: true });
  const added = [...(app.version ? ["tests/install/version.yaml"] : []), ...(app.convex ? ["tests/install/convex.yaml"] : [])];
  const chosen = [...files, ...added].flatMap((file) => ["-f", file]);
  return execFileSync(ENGINE, ["compose", "-p", app.project, ...chosen, ...args], {
    stdio,
    encoding: "utf8",
    env: {
      ...process.env,
      // Not needed to remove a copy.
      PORT: app.url && new URL(app.url).port,
      // Also without them, or those in this folder's .env would count.
      PASSWORD: app.password ?? "",
      LISTEN: app.listen ?? "",
      COMPOSE_PROFILES: "",
      TEST_IMAGE: IMAGE,
      TEST_BACKUPS: app.backups,
      TEST_VERSION: app.version,
      TEST_CONVEX: app.convex?.image,
      TEST_CONVEX_NUMBER: app.convex && String(app.convex.number),
    },
  });
}
