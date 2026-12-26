import http from "node:http";
import type { Duplex } from "node:stream";
import { restorableCopy, statusPage } from "./status.ts";
import type { Status } from "./status.ts";

type Address = { host: string; port: number };

// The only paths that are passed on to Convex: the page's live connection, a file
// the page sends, and a file it reads. Next.js would cut the first file off after
// 10 MB. Both files go by a secret that only a signed-in page is given.
const LIVE = /^\/convex(\/api\/\d[\w.-]*\/sync)$/;
const UPLOAD = /^\/upload(\?token=[^&]+)$/;
const FILE = /^\/file(\/[\da-f-]{36})$/;

// Where the button on a status page leads.
const RESTORE = /^\/restore\/([\w-]+)$/;

/**
 * The only way into the app. It answers from the first second: with a status
 * page until `openTo` is called, and with the app from then on. The button on that
 * page calls `restore` with the Backup that the page names.
 */
export function openDoor(port: number, convex: Address, restore: (copy: string) => void) {
  let status: Status = { kind: "starting" };
  let app: Address | undefined;

  const server = http.createServer((req, res) => {
    if (!isAllowed(req)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("This app only answers to localhost and 127.0.0.1.\n");
    } else if (app) {
      const token = req.method === "POST" && UPLOAD.exec(req.url ?? "")?.[1];
      const file = req.method === "GET" && FILE.exec(req.url ?? "")?.[1];
      if (token) passOn(req, res, { ...convex, path: `/api/storage/upload${token}` });
      else if (file) passOn(req, res, { ...convex, path: `/api/storage${file}` }, AS_PDF);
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
    if (!isAllowed(req)) refuse(socket, "403 Forbidden");
    else if (!app) refuse(socket, "503 Service Unavailable");
    else if (!path) refuse(socket, "404 Not Found");
    else connect(req, socket, head, { ...convex, path });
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
 * The port in compose.yaml keeps other computers out. This keeps out websites
 * open in the Learner's own browser: one can point its name at 127.0.0.1, so
 * any other name is refused, and so is a request that another site's page sends.
 */
function isAllowed({ headers }: http.IncomingMessage) {
  const host = headers.host ?? "";
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return false;
  return headers.origin === undefined || headers.origin === `http://${host.toLowerCase()}`;
}

// Convex repeats the type that the file was sent with. As a web page, the file
// could run its own scripts inside the app.
const AS_PDF = { "content-type": "application/pdf" };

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
