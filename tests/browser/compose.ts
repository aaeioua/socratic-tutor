import { execFileSync } from "node:child_process";
import type { StdioOptions } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

// The same for every run in this checkout, so that a run can remove what a broken one left.
const NAME = `socratic-tutor-test-${createHash("sha256").update(process.cwd()).digest("hex").slice(0, 8)}`;

/**
 * With Claude Code, as in a private build, or without it, as it is published. Or that one
 * with the scripted model where Claude Code would be, for the tests that need a private build.
 */
type Build = "private" | "published" | "scripted";

/** The published build, if it is made already, so that what is tested is what gets published. It is never made anew or removed. */
const READY_IMAGE = process.env.READY_IMAGE;

// What the copies in this checkout run.
const IMAGE = `localhost/${NAME.replace("-test-", ":test-")}`;
const MADE_HERE = { private: IMAGE, published: `${IMAGE}-published` };
const IMAGES: Record<Build, string | undefined> = { ...MADE_HERE, ...(READY_IMAGE && { published: READY_IMAGE }), scripted: READY_IMAGE };

const buildOf = ({ build }: Partial<App>): Build => build ?? (READY_IMAGE ? "scripted" : "private");

/** What runs the copies. */
export const ENGINE = process.env.CONTAINER_ENGINE ?? "podman";

const FILES: Record<Build, string[]> = {
  private: ["compose.yaml", "compose.override.yaml", "tests/browser/compose.yaml"],
  published: ["compose.yaml", "tests/browser/published.yaml"],
  scripted: ["compose.yaml", "tests/browser/scripted.yaml"],
};

/**
 * A copy of the app for tests: its name in Compose, its address, where it keeps its Backups,
 * the folder with the tables and conversions of a later version, if it is one, its
 * password, if it has one, what it has for LISTEN, if anything, and its Convex with the number of
 * that, if it has another than compose.yaml. It is a private build unless it says otherwise,
 * or the ready one with the scripted model if there is one.
 */
export type App = { project: string; url: string; backups: string; version?: string; password?: string; listen?: string; convex?: { image: string; number: number }; build?: Build };

const COPIES = ["shared", "empty", "update", "new", "convex", "published"] as const;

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

/** Makes the build that a copy runs, unless it is ready. */
export function makeBuild(app: App) {
  if (IMAGES[buildOf(app)] !== READY_IMAGE) composeOn(app, ["build"]);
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

/** Removes this checkout's builds, over 1 GB each, but not the layers that make the next ones quick. */
export function removeImages() {
  for (const image of Object.values(MADE_HERE)) {
    const id = execFileSync(ENGINE, ["images", "-q", image], { encoding: "utf8" }).trim();
    if (id) execFileSync(ENGINE, ["image", "rm", "--no-prune", image], { stdio: "inherit" });
  }
}

/** Runs Compose on a copy of the app, and returns what it prints if that isn't shown. */
export function composeOn(app: Pick<App, "project" | "backups"> & Partial<App>, args: string[], stdio: StdioOptions = "inherit") {
  // Or Docker would make it, and it would belong to root.
  fs.mkdirSync(app.backups, { recursive: true });
  const build = buildOf(app);
  const added = [...(app.version ? ["tests/install/version.yaml"] : []), ...(app.convex ? ["tests/install/convex.yaml"] : [])];
  const chosen = [...FILES[build], ...added].flatMap((file) => ["-f", file]);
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
      TEST_IMAGE: IMAGES[build],
      TEST_BACKUPS: app.backups,
      TEST_VERSION: app.version,
      TEST_CONVEX: app.convex?.image,
      TEST_CONVEX_NUMBER: app.convex && String(app.convex.number),
    },
  });
}
