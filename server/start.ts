// Runs on every start of the app's container: makes the app's secrets, opens the
// model's address, waits for Convex, loads the functions into it, then serves.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { loadAuthKey } from "./authKey.ts";
import { openModelAddress } from "./claude.ts";
import { openDoor } from "./door.ts";

const CONVEX = { host: "convex", port: 3210 };
const CONVEX_URL = `http://${CONVEX.host}:${CONVEX.port}`;
const APP = { host: "127.0.0.1", port: 3001 };
const APP_URL = `http://${APP.host}:${APP.port}`;
// Where Convex reaches the model. compose.yaml doesn't open this port.
const MODEL = { url: "http://app:3002", port: 3002, secret: randomBytes(32).toString("hex") };
const ADMIN_KEY = "/keys/admin_key";

const began = Date.now();
const log = (message: string) =>
  console.log(`[start +${((Date.now() - began) / 1000).toFixed(1)}s] ${message}`);

const door = openDoor(3000, CONVEX);
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));

try {
  const authKey = loadAuthKey("/state/auth-key.json");
  openModelAddress(MODEL.port, MODEL.secret);
  await loadFunctions(authKey.publicKeys);
  await startApp(authKey.privateKey);
  door.openTo(APP);
  log("serving");
} catch (error) {
  // Stays up to show what happened. Exiting would only start it over and over.
  const details = error instanceof Error ? error.message : String(error);
  log(`couldn't start: ${details}`);
  door.show({ kind: "failed", details });
}

/** Tries three times, because Convex may restart in the middle of it. */
async function loadFunctions(publicKeys: string) {
  for (let attempt = 1; ; attempt++) {
    await until("Convex", async () => {
      return fs.existsSync(ADMIN_KEY) && (await answers(`${CONVEX_URL}/version`));
    });
    log("Convex is up");
    try {
      // Before the functions, because loading them reads it.
      await convex(["env", "set", "--force"], {
        AUTH_JWKS: publicKeys,
        MODEL_URL: MODEL.url,
        MODEL_SECRET: MODEL.secret,
      });
      await convex(["deploy", "--yes", "--typecheck=disable", "--codegen=disable"]);
      log("functions loaded");
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      log(`loading the functions failed, trying again: ${String(error)}`);
      await sleep(2000);
    }
  }
}

/**
 * Runs Convex's own command line tool against the Convex container. Variables
 * go in as its input, because other programs can see a command's arguments.
 */
async function convex(args: string[], variables: Record<string, string> = {}) {
  const running = promisify(execFile)("node_modules/.bin/convex", args, {
    env: {
      PATH: process.env.PATH,
      HOME: "/tmp",
      NODE_ENV: "production",
      CONVEX_SELF_HOSTED_URL: CONVEX_URL,
      CONVEX_SELF_HOSTED_ADMIN_KEY: fs.readFileSync(ADMIN_KEY, "utf8").trim(),
      // Turns off its crash reports and questions.
      CI: "1",
    },
  });
  const lines = Object.entries(variables).map(([name, value]) => `${name}="${value}"\n`);
  running.child.stdin?.end(lines.join(""));
  await running;
}

/** Starts Next.js where only this container can reach it. */
async function startApp(authPrivateKey: string) {
  const next = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", APP.host, "--port", `${APP.port}`],
    { stdio: "inherit", env: { ...process.env, AUTH_PRIVATE_KEY: authPrivateKey } },
  );
  process.on("exit", () => next.kill());

  let serving = false;
  const stopped = new Promise<never>((_resolve, reject) => {
    next.on("exit", (code) => {
      // Once it has served, a new start is the best repair, and Compose does that.
      if (serving) process.exit(1);
      reject(new Error(`Next.js stopped with code ${code}.`));
    });
  });
  await Promise.race([until("Next.js", () => answers(APP_URL)), stopped]);
  serving = true;
}

async function until(name: string, isReady: () => Promise<boolean>) {
  const giveUp = Date.now() + 5 * 60_000;
  while (!(await isReady())) {
    if (Date.now() > giveUp) throw new Error(`${name} didn't answer within five minutes.`);
    await sleep(200);
  }
}

async function answers(url: string) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}
