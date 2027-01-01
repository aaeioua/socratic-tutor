import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { fieldsOf } from "../convex/checks.ts";

const LASTS = 90 * 24 * 60 * 60_000;
const FREE_TRIES = 5;
const FIRST_WAIT = 30_000;
const LONGEST_WAIT = 15 * 60_000;

export type Lock = NonNullable<ReturnType<typeof lockWith>>;

/**
 * What asks for the password, if there is one. A device that has given it gets a
 * signed cookie. The file has the key for that, which is new with each password, so
 * that another one, or none for a time, ends every sign-in.
 */
export function lockWith(password: string, file: string) {
  if (!password) {
    fs.rmSync(file, { force: true });
    return undefined;
  }
  const key = keyFor(password, file);
  // Browsers share cookies between the ports of a computer, and another install may be on one.
  const name = `sign-in-${createHash("sha256").update(key).digest("hex").slice(0, 8)}`;
  // Under this name, browsers take a cookie only over https. Plain http can't replace it.
  const secureName = `__Host-${name}`;
  const sign = (until: string) => createHmac("sha256", key).update(until).digest("base64url");

  // One count for everyone, because an address can be changed or shared.
  let wrong = 0;
  let waitsUntil = 0;
  const wait = () => Math.max(0, waitsUntil - Date.now());

  return {
    /** How long nobody can try, in milliseconds. */
    wait,

    /** When the sign-in that a request brings ends, if it has a valid one. */
    signedInUntil({ cookie = "" }: IncomingHttpHeaders) {
      for (const one of cookie.split(";")) {
        const [given, value = ""] = one.trim().split("=");
        if (given !== name && given !== secureName) continue;
        const [until = "", signature = ""] = value.split(".");
        if (isSame(signature, sign(until)) && Number(until) > Date.now()) return Number(until);
      }
      return undefined;
    },

    /** Tries a password, unless there is a wait. */
    give(given: string, isHttps: boolean): { cookie: string } | { wasWrong: boolean } {
      if (wait() > 0) return { wasWrong: false };
      if (!isSame(given, password)) {
        wrong++;
        if (wrong >= FREE_TRIES) {
          waitsUntil = Date.now() + Math.min(FIRST_WAIT * 2 ** (wrong - FREE_TRIES), LONGEST_WAIT);
        }
        return { wasWrong: true };
      }
      wrong = 0;
      const until = String(Date.now() + LASTS);
      const cookie = `${isHttps ? secureName : name}=${until}.${sign(until)}`;
      // Lax, or a link from another site would lead to the password page.
      const rules = `Path=/; Max-Age=${LASTS / 1000}; HttpOnly; SameSite=Lax`;
      return { cookie: `${cookie}; ${rules}${isHttps ? "; Secure" : ""}` };
    },
  };
}

/** The key that the last start used, if the password is still the same, or a new one. */
function keyFor(password: string, file: string) {
  const checkOf = (key: string) => scryptSync(password, key, 32).toString("base64url");
  try {
    const { key, check } = fieldsOf(JSON.parse(fs.readFileSync(file, "utf8")));
    if (typeof key === "string" && typeof check === "string" && isSame(check, checkOf(key))) return key;
  } catch {
    // The first start with a password, or a file that is no use.
  }
  const key = randomBytes(32).toString("base64url");
  try {
    // First, or the old key would count again if the new one can't be kept.
    fs.rmSync(file, { force: true });
    // Renamed into place, so that stopping halfway can't leave half a key.
    fs.writeFileSync(`${file}.new`, JSON.stringify({ key, check: checkOf(key) }), { mode: 0o600 });
    fs.renameSync(`${file}.new`, file);
  } catch (error) {
    // The disk may be full, and then the app's pages have to say so.
    console.log(`[start] sign-ins will end with the next start: ${String(error)}`);
  }
  return key;
}

/** Takes the same time wherever the two differ. */
export function isSame(a: string, b: string) {
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(a), hash(b));
}
