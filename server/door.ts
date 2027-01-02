import http from "node:http";
import type { Duplex } from "node:stream";
import { sendBackup, sendList } from "./download.ts";
import type { Lock } from "./lock.ts";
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

// Where the password is sent, with the address in the app to go to then.
const SIGN_IN = /^\/sign-in(?:\?to=([^&]*))?$/;

// What an open page asks for again and again.
const TOKEN = "/auth/token";

// More than any password needs, in bytes.
const LONGEST_FORM = 10_000;

// Node can't wait longer. The page opens its live connection again by itself.
const LONGEST_TIMER = 2 ** 31 - 1;

/**
 * The only way into the app. It answers from the first second: with a status
 * page until `openTo` is called, and with the app from then on. The button on that
 * page calls `restore` with the Backup that the page names. `folder` is where the Backups
 * are. With a lock, all of the app needs a sign-in, also at localhost: a proxy on this
 * computer looks the same.
 */
export function openDoor(port: number, convex: Address, { folder, restore }: { folder: string; restore: (copy: string) => void }, lock?: Lock) {
  let status: Status = { kind: "starting" };
  let app: Address | undefined;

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
      if (backups) {
        const [, copy] = backups;
        (copy ? sendBackup(folder, copy, res) : sendList(folder, res)).catch((error: unknown) => {
          // Also when the Learner cancels the download.
          console.error("[backup] not sent:", error);
          res.destroy();
        });
      } else if (token) passOn(req, res, { ...convex, path: `/api/storage/upload${token}` });
      else if (file) passOn(req, res, { ...convex, path: `/api/storage${file}` }, kind === "photo" ? AS_PHOTO : { ...AS_PDF, ...savedAs(name) });
      else passOn(req, res, { ...app, path: req.url });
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
      res.writeHead(503, headers).end(body);
    }
  });

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const path = LIVE.exec(req.url ?? "")?.[1];
    const until = signedInUntil(req);
    if (!isAllowed(req, lock !== undefined)) refuse(socket, "403 Forbidden");
    else if (until === undefined) refuse(socket, "401 Unauthorized");
    else if (!app) refuse(socket, "503 Service Unavailable");
    else if (!path) refuse(socket, "404 Not Found");
    else {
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
    openTo(address: Address) {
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
