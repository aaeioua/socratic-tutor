// How the programs in this container reach the Convex container.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

export const CONVEX = { host: "convex", port: 3210 };
export const CONVEX_URL = `http://${CONVEX.host}:${CONVEX.port}`;
export const ADMIN_KEY = "/keys/admin_key";
/** There while data that only a newer Convex can use is set aside, with the name of its folder. compose.yaml makes it, before Convex answers. */
export const SET_ASIDE = "/keys/set-aside";
/** That name again, once a Backup has taken the place of that data. Without it, a newer Convex gets the data back. */
export const REPLACED = "/keys/from-app/replaced";

/** The address of a stored file, or for sending one. Convex gives its own for itself, which only it can use. */
export function fromHere(address: string) {
  const { pathname, search } = new URL(address);
  return `${CONVEX_URL}${pathname}${search}`;
}

// Longer than anything should take, also on a slow disk.
const GIVE_UP_AFTER = 30 * 60_000;

/**
 * Runs Convex's own command line tool against the Convex container, and returns
 * what it prints. Variables go in as its input, because other programs can see a
 * command's arguments. The functions it loads are those in the folder it runs in.
 */
export async function convex(args: string[], variables: Record<string, string> = {}, folder = process.cwd()) {
  const running = promisify(execFile)(path.resolve("node_modules/.bin/convex"), args, {
    cwd: folder,
    timeout: GIVE_UP_AFTER,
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
  return (await running).stdout;
}

/** Sets one variable of the functions' environment, or takes it away. It holds from the next call, through restarts and updates. */
export async function setVariable(name: string, value: string | undefined) {
  if (value === undefined) await convex(["env", "remove", name]);
  else await convex(["env", "set", "--force"], { [name]: value });
}
