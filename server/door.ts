import { randomUUID } from "node:crypto";
import http from "node:http";
import type { Duplex } from "node:stream";
import { timeOf } from "./backup.ts";
import type { Versions } from "./backup.ts";
import { sendBackup, sendJson, sendList } from "./download.ts";
import type { BackupList } from "./download.ts";
import type { Lock } from "./lock.ts";
import { checkBackup, keepUploads, Refusal } from "./restore.ts";
import { passwordPage, restorableCopy, signInForm, statusPage } from "./status.ts";
import type { Status } from "./status.ts";

type Address = { host: string; port: number };

// The only paths that are passed on to Convex: the page's live connection, a file
// the page sends, and a Source or photo it reads. Next.js would cut the first file off
// after 10 MB. They all go by a secret that only a signed-in page is given.
const LIVE = /^\/convex(\/api\/\d[\w.-]*\/sync)$/;
const UPLOAD = /^\/upload(\?token=[^&]+)$/;
const FILE = /^\/(file|photo)(\/[\da-f-]{36})(?:\?save=([^&]*))?$/;

// Where the button on a status page leads.
const RESTORE = /^\/restore\/([\w-]+)$/;

// The list of Backups, and one of them to download. Both are asked for with POST, because a
// browser then always says which site's page asks. A link on another site wouldn't.
const BACKUPS = /^\/backups(?:\/([\w-]+))?$/;

// One of them to restore, or one that the page has sent with PUT to /backups. That can also be given up, with DELETE.
const RESTORE_OPEN = /^\/backups\/([\w-]+)\/restore$/;
const UPLOADED = /^\/backups\/uploaded\/([\w-]+)(\/restore)?$/;

// Where the password is sent, with the address in the app to go to then.
const SIGN_IN = /^\/sign-in(?:\?to=([^&]*))?$/;

// What an open page asks for again and again.
const TOKEN = "/auth/token";

// More than any password needs, in bytes.
const LONGEST_FORM = 10_000;

// Node can't wait longer. The page opens its live connection again by itself.
const LONGEST_TIMER = 2 ** 31 - 1;

type Backups = {
  /** Where they are. */
  folder: string;
  /** What this app can open. */
  has: Versions;
  /** Replaces everything with one of them. `from` is the place of one that was sent, which is then to be removed. */
  restore: (copy: string, from?: string) => void;
};

/**
 * The only way into the app. It answers from the first second: with a status
 * page until `openTo` is called, and with the app from then on, until a Backup is
 * restored. The button on a status page restores the one that the page names, and the app's
 * own page any. With a lock, all of the app needs a sign-in, also at localhost: a proxy on this
 * computer looks the same.
 */
export function openDoor(port: number, convex: Address, { folder, has, restore }: Backups, lock?: Lock) {
  let status: Status = { kind: "starting" };
  let app: Address | undefined;
  // Tells a page that slept through a restore that what it shows was replaced. Empty if there was none since the start.
  let lastRestore = "";
  let notRestored: BackupList["notRestored"] = null;
  const uploads = keepUploads(folder, has);
  // What goes through to the app and to Convex now.
  const passing = new Set<Duplex | http.ServerResponse>();
  const letThrough = (one: Duplex | http.ServerResponse) => {
    passing.add(one);
    one.on("close", () => passing.delete(one));
  };

  /** When the sender's sign-in ends, or undefined without one. */
  const signedInUntil = (req: http.IncomingMessage) => (lock ? lock.signedInUntil(req.headers) : Infinity);

  /**
   * Answers what needs no sign-in, or has none: takes the password, or asks for it and
   * says what is wrong if the app can't open. Returns whether it did.
   */
  function guard(lock: Lock, req: http.IncomingMessage, res: http.ServerResponse) {
    const { method, url = "/" } = req;
    const given = SIGN_IN.exec(url);
    const to = given ? insideTheApp(given[1]) : method === "GET" ? url : "/";
    const askToSignIn = (wasWrong = false) => {
      const form = signInForm({ to, wasWrong, wait: lock.wait() });
      const { headers, body } = app ? passwordPage(form) : statusPage(status, form);
      // An open page takes 503 for a restart and would go on asking.
      res.writeHead(app || url === TOKEN ? 401 : 503, headers).end(body);
    };

    if (given && method === "POST") {
      const signIn = async () => {
        const outcome = lock.give((await formIn(req)).get("password") ?? "", isHttps(req));
        if ("wasWrong" in outcome) askToSignIn(outcome.wasWrong);
        else res.writeHead(303, { Location: to, "Set-Cookie": outcome.cookie, "Cache-Control": "no-store" }).end();
      };
      signIn().catch(() => res.destroy());
    } else if (signedInUntil(req) === undefined) askToSignIn();
    else if (given) res.writeHead(303, { Location: to }).end();
    else return false;
    return true;
  }

  /** Shuts the app, so that nothing more is written, and has the Backup restored. */
  function shutAndRestore(copy: string, from?: string) {
    app = undefined;
    // Before the pages lose their connection, because they then ask what is going on.
    status = { kind: "restoring" };
    for (const one of passing) one.destroy();
    restore(copy, from);
  }

  /** Answers what the page in Settings asks for to restore a Backup, or returns undefined if this is something else. */
  function forRestoring(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> | undefined {
    const { method, url = "" } = req;
    const [, id, toRestore] = UPLOADED.exec(url) ?? [];
    const copy = RESTORE_OPEN.exec(url)?.[1];
    if (method === "PUT" && url === "/backups") return uploads.take(req).then((taken) => sendJson(res, 200, taken));
    if (method === "DELETE" && id && !toRestore) return uploads.discard(id).then(() => void res.writeHead(204).end());
    if (method === "POST" && id && toRestore) return restoreSent(id);
    if (method === "POST" && copy) return restoreKept(copy);
    return undefined;

    async function restoreSent(id: string) {
      const uploaded = uploads.takeOut(id);
      if (!uploaded) throw new Refusal("The app no longer has this file. Choose the file again.");
      res.writeHead(202).end();
      shutAndRestore(uploaded.copy, uploaded.folder);
    }

    async function restoreKept(copy: string) {
      await checkBackup(folder, copy, has);
      // The Learner has called it off, or is gone.
      if (res.destroyed) return;
      // Unless another page was quicker. Then this one loads again all the same.
      res.writeHead(202).end();
      if (app) shutAndRestore(copy);
    }
  }

  const server = http.createServer((req, res) => {
    if (status.kind === "no_password") {
      // Under any name, because it gives nothing away. An open page loads again on a 401.
      const { headers, body } = statusPage(status);
      res.writeHead(req.url === TOKEN ? 401 : 503, headers).end(body);
    } else if (!isAllowed(req, lock !== undefined)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end(lock ? "This came from another site's page.\n" : "This app only answers to localhost and 127.0.0.1.\n");
    } else if (lock && guard(lock, req, res)) {
      // It has answered.
    } else if (app) {
      const token = req.method === "POST" && UPLOAD.exec(req.url ?? "")?.[1];
      const [, kind, file, name] = (req.method === "GET" && FILE.exec(req.url ?? "")) || [];
      const backups = req.method === "POST" && BACKUPS.exec(req.url ?? "");
      const restoring = forRestoring(req, res);
      if (restoring) {
        restoring.catch((error: unknown) => {
          if (error instanceof Refusal) return sendJson(res, 422, { message: error.message });
          // Also when the Learner leaves while the file is sent.
          console.error("[restore] broken off:", error);
          res.destroy();
        });
        return;
      }
      if (backups) {
        const [, copy] = backups;
        (copy ? sendBackup(folder, copy, res) : sendList(folder, notRestored, res)).catch((error: unknown) => {
          // Also when the Learner cancels the download.
          console.error("[backup] not sent:", error);
          res.destroy();
        });
        return;
      }
      letThrough(res);
      if (token) passOn(req, res, { ...convex, path: `/api/storage/upload${token}` });
      else if (file) passOn(req, res, { ...convex, path: `/api/storage${file}` }, kind === "photo" ? AS_PHOTO : { ...AS_PDF, ...savedAs(name) });
      else passOn(req, res, { ...app, path: req.url }, req.url === TOKEN ? { "x-last-restore": lastRestore } : {});
    } else if (req.method === "POST") {
      const copy = RESTORE.exec(req.url ?? "")?.[1];
      // Not from a page that is out of date, nor twice.
      if (copy && restorableCopy(status) === copy) {
        status = { kind: "restoring" };
        restore(copy);
      }
      res.writeHead(303, { Location: "/" }).end();
    } else {
      const { headers, body } = statusPage(status);
      // An open page takes 503 for a restart and would stay as it is, with what is being replaced.
      const isReplaced = status.kind === "restoring" && req.url === TOKEN;
      res.writeHead(isReplaced ? 410 : 503, headers).end(body);
    }
  });
  // Node's own is five minutes, and a large Backup from another device can take longer.
  server.requestTimeout = 0;

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const path = LIVE.exec(req.url ?? "")?.[1];
    const until = signedInUntil(req);
    if (!isAllowed(req, lock !== undefined)) refuse(socket, "403 Forbidden");
    else if (until === undefined) refuse(socket, "401 Unauthorized");
    else if (!app) refuse(socket, "503 Service Unavailable");
    else if (!path) refuse(socket, "404 Not Found");
    else {
      letThrough(socket);
      connect(req, socket, head, { ...convex, path });
      const ending = setTimeout(() => socket.destroy(), Math.min(until - Date.now(), LONGEST_TIMER));
      socket.on("close", () => clearTimeout(ending));
    }
  });

  server.listen(port);

  return {
    server,
    show(next: Status) {
      status = next;
    },
    /** `unchanged` says which Backup was to be restored and why nothing was replaced. */
    openTo(address: Address, unchanged?: { copy: string; isBackedUp: boolean; details: string }) {
      notRestored = unchanged ? { time: timeOf(unchanged.copy), isBackedUp: unchanged.isBackedUp, details: unchanged.details } : null;
      if (status.kind === "restoring" && !unchanged) lastRestore = randomUUID();
      app = address;
    },
  };
}

/**
 * Keeps out websites open in the Learner's own browser: a request that another site's
 * page sends is refused. Such a site can also point its own name at 127.0.0.1. With a
 * lock that leads only to the password page. Without one, any name but this computer's
 * is refused. Other computers can send any name: the port in compose.yaml keeps them
 * out, or the app doesn't open.
 */
function isAllowed(req: http.IncomingMessage, isLocked: boolean) {
  const { host = "", origin } = req.headers;
  if (!isLocked && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return false;
  const scheme = isLocked && isHttps(req) ? "https" : "http";
  return origin === undefined || origin === `${scheme}://${host.toLowerCase()}`;
}

/** Whether the browser uses https, with a proxy in between. Not every proxy says so, but the page's own requests do. */
function isHttps({ headers }: http.IncomingMessage) {
  return /^https\b/i.test(String(headers["x-forwarded-proto"])) || headers.origin?.startsWith("https://") === true;
}

/** The address that a sign-in leads to, or the first page if that would leave the app. */
function insideTheApp(to = "") {
  try {
    const { origin, pathname, search } = new URL(decodeURIComponent(to), "http://app");
    // A path can begin with two slashes, which a browser takes for another site.
    if (origin === "http://app" && !pathname.startsWith("//")) return `${pathname}${search}`;
  } catch {
    // Not an address.
  }
  return "/";
}

/** The fields of a form, or none if it is too long to be ours. */
async function formIn(req: http.IncomingMessage) {
  const parts: Buffer[] = [];
  let length = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    length += part.length;
    if (length <= LONGEST_FORM) parts.push(part);
  }
  return new URLSearchParams(length <= LONGEST_FORM ? Buffer.concat(parts).toString() : "");
}

// Convex repeats the type that the file was sent with. As a web page, the file
// could run its own scripts inside the app.
const AS_PDF = { "content-type": "application/pdf" };
const AS_PHOTO = { "content-type": "image/jpeg" };

/** Has the browser save a file under the name in the address, if there is one, and as a text if it is named as one or as a saved page. */
function savedAs(given?: string) {
  if (given === undefined) return {};
  try {
    const wanted = decodeURIComponent(given);
    // Nothing that could end the name stays as it is, so whatever comes after it is part of it.
    const name = encodeURIComponent(wanted).replaceAll(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
    return {
      ...(/\.(md|txt|html)$/.test(wanted) && { "content-type": "text/plain" }),
      ...(wanted.endsWith(".epub") && { "content-type": "application/epub+zip" }),
      "content-disposition": `attachment; filename*=UTF-8''${name}`,
    };
  } catch {
    // The name isn't readable, so the browser makes one up.
    return { "content-disposition": "attachment" };
  }
}

function passOn(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  target: Address & { path?: string },
  // Named in small letters, as Node names the answer's own, so that these win.
  changed: http.OutgoingHttpHeaders = {},
) {
  const { method, headers } = req;
  const forwarded = http.request({ ...target, method, headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, {
      ...answer.headers,
      ...changed,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    });
    answer.pipe(res);
    answer.on("error", () => res.destroy());
  });
  forwarded.on("error", () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(502).end();
  });
  res.on("close", () => forwarded.destroy());
  req.pipe(forwarded);
}

/** Joins the two ends only once Convex agrees, so nothing else can reach it. */
function connect(
  { headers }: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
  target: Address & { path: string },
) {
  const forwarded = http.request({ ...target, headers });
  forwarded.on("upgrade", (answer, upstream, upstreamHead) => {
    const lines = Object.entries(answer.headers).map(
      ([name, value]) => `${name}: ${String(value)}`,
    );
    socket.write(["HTTP/1.1 101 Switching Protocols", ...lines, "", ""].join("\r\n"));
    socket.write(upstreamHead);
    upstream.write(head);
    upstream.on("error", () => socket.destroy());
    upstream.on("close", () => socket.destroy());
    socket.on("close", () => upstream.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  forwarded.on("response", (answer) => {
    answer.resume();
    refuse(socket, "502 Bad Gateway");
  });
  forwarded.on("error", () => refuse(socket, "502 Bad Gateway"));
  socket.on("close", () => forwarded.destroy());
  forwarded.end();
}

function refuse(socket: Duplex, status: string) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
