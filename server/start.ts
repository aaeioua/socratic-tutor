// Runs on every start of the app's container: makes the app's secrets, opens the
// model's address, gets the data in Convex ready for this version, then serves,
// and makes a Backup every day. If it is open to the network without a password, it
// does none of that and only says so.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { DATA_VERSION } from "../convex/conversions.ts";
import { loadAuthKey } from "./authKey.ts";
import { startBackingUp } from "./backup.ts";
import { CONVEX, setVariable } from "./convex.ts";
import { openDoor } from "./door.ts";
import { isPrivate } from "./engine.ts";
import { answers, openable, thisInstall, until } from "./install.ts";
import { openKeyAddress } from "./keyAddress.ts";
import { lockWith } from "./lock.ts";
import { messageOf, openData, replaceData, restoreData } from "./opening.ts";
import type { NotReplaced } from "./opening.ts";
import { clearUploads } from "./restore.ts";
import type { Problem } from "./status.ts";

const APP = { host: "127.0.0.1", port: 3001 };
const APP_URL = `http://${APP.host}:${APP.port}`;
// Where Convex reaches the model, and has the OpenRouter key set. compose.yaml doesn't open these ports.
const MODEL = { url: "http://app:3002", port: 3002 };
const KEY = { url: "http://app:3003", port: 3003 };
// For both of them.
const SECRET = randomBytes(32).toString("hex");
// Where Convex reaches the Ollama in compose.yaml, which Compose only starts if the Learner has it on.
const isOllamaOn = (process.env.COMPOSE_PROFILES ?? "").split(",").some((name) => name.trim() === "ollama");
const OLLAMA_BESIDE = isOllamaOn ? "ollama:11434" : "";

let isAppRunning = false;

const began = Date.now();
const log = (message: string) =>
  console.log(`[start +${((Date.now() - began) / 1000).toFixed(1)}s] ${message}`);

const lock = lockWith(process.env.PASSWORD ?? "", "/state/sign-in.json");
// Only the lock needs it, and none of the programs started from here.
delete process.env.PASSWORD;
// Compose opens the port, so only it knows where. What isn't surely this computer counts as the network.
const isOpenToNetwork = !/^(127\.[\d.]+|\[?::1\]?)?$/.test(process.env.LISTEN ?? "");

const has = { version: DATA_VERSION, convex: thisInstall.convex };
const place = { folder: "/backups", hadData: "/state/had-data", openedWith: "/state/convex-number", has };
// Only while the app is open.
let stopBackingUp: (() => Promise<void>) | undefined;
const restore = (copy: string, from?: string) =>
  void openWith(async () => {
    const stop = stopBackingUp;
    stopBackingUp = undefined;
    if (!stop) return restoreData(install(), place, copy);
    try {
      // It and the Backup of what is there now would get in each other's way.
      await stop();
      return await replaceData(install(), place, copy, from);
    } finally {
      if (from) await fs.rm(from, { recursive: true, force: true });
    }
  });
const door = openDoor(3000, CONVEX, { folder: place.folder, has: place.has, restore }, lock);
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));

const authKey = () => loadAuthKey("/state/auth-key.json");
// The OpenRouter key isn't among these, so that it stays as it is.
const install = () =>
  openable({
    AUTH_JWKS: authKey().publicKeys,
    MODEL_URL: MODEL.url,
    KEY_URL: KEY.url,
    MODEL_SECRET: SECRET,
    LANGUAGES_FOLDER: "/languages",
    // Also if it is off, or the address from before would stay.
    OLLAMA_BESIDE,
    WITHOUT_CLAUDE: isPrivate ? "" : "yes",
  });

if (isOpenToNetwork && !lock) show({ kind: "no_password" });
else {
  // It brings Claude Code, which the published build doesn't have.
  if (isPrivate) (await import("./claude.ts")).openModelAddress(MODEL.port, SECRET);
  // A folder that can't be read is a failed Backup, which the Learner is told of.
  await clearUploads(place.folder).catch((error: unknown) => console.error("[start] old uploads stay:", error));
  openKeyAddress(KEY.port, SECRET, setVariable);
  await openWith(() => openData(install(), place));
}

/** Opens the app once the data is ready. If that can't be, it stays up to show what happened. Exiting would only start it over and over. */
async function openWith(getReady: () => Promise<Problem | NotReplaced | null>) {
  try {
    const problem = await getReady();
    if (problem && problem.kind !== "not_replaced") return show(problem);
    // It keeps running while a Backup is restored, out of reach.
    if (!isAppRunning) await startApp(authKey().privateKey);
    isAppRunning = true;
    door.openTo(APP, problem ?? undefined);
    log(problem ? `serving what was there: ${problem.details}` : "serving");
    stopBackingUp = startBackingUp(place.folder, install());
  } catch (error) {
    show({ kind: "failed", details: messageOf(error) });
  }
}

function show(problem: Problem) {
  log(`not opening: ${JSON.stringify(problem)}`);
  door.show(problem);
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
