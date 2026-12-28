// Runs on every start of the app's container: makes the app's secrets, opens the
// model's address, gets the data in Convex ready for this version, then serves,
// and makes a Backup every day. If it is open to the network without a password, it
// does none of that and only says so.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { DATA_VERSION } from "../convex/conversions.ts";
import { loadAuthKey } from "./authKey.ts";
import { keepBackingUp } from "./backup.ts";
import { openModelAddress } from "./claude.ts";
import { CONVEX } from "./convex.ts";
import { openDoor } from "./door.ts";
import { answers, openable, until } from "./install.ts";
import { lockWith } from "./lock.ts";
import { messageOf, openData, restoreData } from "./opening.ts";
import type { Problem } from "./status.ts";

const APP = { host: "127.0.0.1", port: 3001 };
const APP_URL = `http://${APP.host}:${APP.port}`;
// Where Convex reaches the model. compose.yaml doesn't open this port.
const MODEL = { url: "http://app:3002", port: 3002, secret: randomBytes(32).toString("hex") };

const began = Date.now();
const log = (message: string) =>
  console.log(`[start +${((Date.now() - began) / 1000).toFixed(1)}s] ${message}`);

const lock = lockWith(process.env.PASSWORD ?? "", "/state/sign-in.json");
// Only the lock needs it, and none of the programs started from here.
delete process.env.PASSWORD;
// Compose opens the port, so only it knows where. What isn't surely this computer counts as the network.
const isOpenToNetwork = !/^(127\.[\d.]+|\[?::1\]?)?$/.test(process.env.LISTEN ?? "");

const door = openDoor(3000, CONVEX, (copy) => void openWith(() => restoreData(install(), place, copy)), lock);
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));

const authKey = () => loadAuthKey("/state/auth-key.json");
const install = () =>
  openable({ AUTH_JWKS: authKey().publicKeys, MODEL_URL: MODEL.url, MODEL_SECRET: MODEL.secret, LANGUAGES_FOLDER: "/languages" });
const place = { folder: "/backups", hadData: "/state/had-data", version: DATA_VERSION };

if (isOpenToNetwork && !lock) show({ kind: "no_password" });
else {
  openModelAddress(MODEL.port, MODEL.secret);
  await openWith(() => openData(install(), place));
}

/** Opens the app once the data is ready. If that can't be, it stays up to show what happened. Exiting would only start it over and over. */
async function openWith(getReady: () => Promise<Problem | null>) {
  try {
    const problem = await getReady();
    if (problem) return show(problem);
    await startApp(authKey().privateKey);
    door.openTo(APP);
    log("serving");
    void keepBackingUp(place.folder, install());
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
