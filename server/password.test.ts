// @vitest-environment node
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDoor } from "./door";
import { lockWith } from "./lock";
import type { Status } from "./status";

const PASSWORD = "a $b # c";
const WRONG = "That isn't the password. It's in the <code>.env</code> file beside <code>compose.yaml</code>.";
const DAY = 24 * 60 * 60_000;
const COPY = "2026-12-26T07-15-00Z";

/** What got past the door, to stand-ins for Next.js and Convex. */
let passed: string[];
let behind: http.Server;
let folder: string;
let door: ReturnType<typeof openDoor>;
const restore = vi.fn<(copy: string) => void>();

const portOf = (server: http.Server) => (server.address() as AddressInfo).port;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  passed = [];
  restore.mockClear();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-"));
  behind = http.createServer((req, res) => {
    passed.push(`${req.method} ${req.url}`);
    res.end("The app");
  });
  behind.on("upgrade", (req, socket) => {
    passed.push(`live ${req.url}`);
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
  });
  await once(behind.listen(0, "127.0.0.1"), "listening");
  await start(PASSWORD);
});
afterEach(() => {
  vi.useRealTimers();
  for (const server of [door.server, behind]) {
    server.close();
    server.closeAllConnections();
  }
  fs.rmSync(folder, { recursive: true });
});

/** Starts the app, again if it runs, with what it keeps from one start to the next. */
async function start(password: string, problem?: Status) {
  door?.server.close();
  const address = { host: "127.0.0.1", port: portOf(behind) };
  door = openDoor(0, address, { folder, has: { version: 3, convex: 2 }, restore }, lockWith(password, path.join(folder, "sign-in.json")));
  if (!door.server.listening) await once(door.server, "listening");
  if (problem) door.show(problem);
  else door.openTo(address);
}

type Asked = { method?: string; headers?: http.OutgoingHttpHeaders; body?: string };

/** One request as a browser sends it. */
function ask(url: string, { method = "GET", headers = {}, body }: Asked = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const options = { host: "127.0.0.1", port: portOf(door.server), path: url, method, agent: false };
    const req = http.request({ ...options, headers: { host: "localhost:3000", ...headers } });
    req.on("error", reject);
    req.on("upgrade", (answer, socket) => {
      socket.on("error", () => undefined);
      socket.on("close", () => passed.push("live connection ended"));
      resolve({ status: 101, headers: answer.headers, body: "" });
    });
    req.on("response", (answer) => {
      let text = "";
      answer.setEncoding("utf8").on("data", (part: string) => (text += part));
      answer.on("end", () => resolve({ status: answer.statusCode!, headers: answer.headers, body: text }));
    });
    req.end(body);
  });
}

const LIVE = { connection: "Upgrade", upgrade: "websocket" };

const give = (password: string, headers = {}, to = "%2F") =>
  ask(`/sign-in?to=${to}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams({ password }).toString(),
  });

/** Gives the right password, and returns what the browser sends from then on. */
async function signIn(headers = {}) {
  const [cookie] = (await give(PASSWORD, headers)).headers["set-cookie"] ?? [];
  return { cookie: cookie?.split(";")[0] };
}

test("without a sign-in, nothing is handed out or accepted", async () => {
  const page = await ask("/projects/1?a=b");
  expect(page.status).toBe(401);
  expect(page.body).toContain("<h1>Socratic Tutor</h1>");
  expect(page.body.match(/<input/g)).toHaveLength(1);
  expect(page.body).toContain("<button>Open</button>");
  expect(page.headers["cache-control"]).toBe("no-store");

  const [file, photo] = [`/file/${"a".repeat(36)}`, `/photo/${"a".repeat(36)}`];
  for (const url of ["/", "/auth/token", "/_next/static/app.js", "/pdfjs/pdf.worker.min.mjs", file, `${file}?save=Book.pdf`, photo, "/nothing"]) {
    expect([url, (await ask(url)).status]).toEqual([url, 401]);
  }
  expect((await ask("/upload?token=a", { method: "POST", body: "book" })).status).toBe(401);
  expect((await ask("/convex/api/1.52.0/sync", { headers: LIVE })).status).toBe(401);
  // Nor with one that is made up.
  const [name] = (await signIn()).cookie!.split("=");
  for (const value of ["", "x", `${Date.now() + DAY}.`, `${Date.now() + DAY}.x`]) {
    expect((await ask("/", { headers: { cookie: `${name}=${value}` } })).status).toBe(401);
  }
  expect(passed).toEqual([]);
});

test("the password opens the app, at the address that was asked for", async () => {
  const page = await ask("/projects/1?a=b");
  const [, action] = /action="([^"]*)"/.exec(page.body)!;
  const [, to] = /to=(.*)/.exec(action!)!;
  const answer = await give(PASSWORD, {}, to);
  expect(answer.status).toBe(303);
  expect(answer.headers.location).toBe("/projects/1?a=b");
  const [cookie] = answer.headers["set-cookie"]!;
  expect(cookie).toMatch(/; HttpOnly\b/);
  expect(cookie).toMatch(/; SameSite=Lax\b/);
  expect(cookie).not.toMatch(/Secure/);

  const headers = { cookie: `theme=dark; ${cookie!.split(";")[0]}` };
  expect((await ask("/projects/1", { headers })).body).toBe("The app");
  await ask("/upload?token=a", { method: "POST", headers, body: "book" });
  expect((await ask("/convex/api/1.52.0/sync", { headers: { ...headers, ...LIVE } })).status).toBe(101);
  expect(passed).toEqual(["GET /projects/1", "POST /api/storage/upload?token=a", "live /api/1.52.0/sync"]);
});

test("a sign-in leads nowhere but into the app", async () => {
  for (const to of ["//evil.example", String.raw`/\evil.example`, "https://evil.example", "/\t/evil.example", "/.//evil.example"]) {
    const { location } = (await give(PASSWORD, {}, encodeURIComponent(to))).headers;
    expect([to, location]).toEqual([to, "/"]);
  }
  expect((await give(PASSWORD, {}, "%")).headers.location).toBe("/");
});

test("a wrong password says where the right one is, and neither is on the page", async () => {
  const answer = await give("mistyped");
  expect(answer.body).not.toContain("mistyped");
  expect(answer.body).not.toContain(PASSWORD);
  expect(answer.body).toContain(WRONG);
  expect(answer.headers["set-cookie"]).toBeUndefined();
  expect((await give("")).body).toContain(WRONG);
  // Longer than any password. It is not kept in memory.
  expect((await give("a".repeat(100_000))).headers["set-cookie"]).toBeUndefined();
});

test("after five wrong tries there is a wait, which doubles up to 15 minutes, and not for a device that is signed in", async () => {
  const headers = await signIn();
  for (let i = 0; i < 4; i++) expect((await give("wrong")).body).not.toContain("Wait");

  const waits = [
    [30, "30 seconds"],
    [60, "60 seconds"],
    [120, "2 minutes"],
    [240, "4 minutes"],
    [480, "8 minutes"],
    [900, "15 minutes"],
    [900, "15 minutes"],
  ] as const;
  for (const [seconds, said] of waits) {
    const refused = await give("wrong");
    expect(refused.body).toContain(WRONG);
    expect(refused.body).toContain(`Wait ${said}`);
    vi.setSystemTime(Date.now() + seconds * 1000 - 1000);
    // The right one too, and trying during a wait doesn't make it longer.
    const early = await give(PASSWORD);
    expect(early.headers["set-cookie"]).toBeUndefined();
    expect(early.body).toContain("Wait 1 second,");
    expect(early.body).not.toContain(WRONG);
    expect((await ask("/")).body).toContain("Wait 1 second,");
    expect((await ask("/", { headers })).body).toBe("The app");
    vi.setSystemTime(Date.now() + 1000);
  }
  expect((await signIn()).cookie).toBeDefined();
  // And the count begins again.
  expect((await give("wrong")).body).not.toContain("Wait");
});

test("tries that come at the same time are counted one by one", async () => {
  const answers = await Promise.all(Array.from({ length: 20 }, () => give("wrong")));
  expect(answers.filter(({ body }) => body.includes(WRONG))).toHaveLength(5);
});

test("a sign-in lasts 90 days, also through a restart", async () => {
  const headers = await signIn();
  vi.setSystemTime(Date.now() + 90 * DAY - 200);
  await start(PASSWORD);
  expect((await ask("/", { headers })).body).toBe("The app");
  await ask("/convex/api/1.52.0/sync", { headers: { ...headers, ...LIVE } });
  // The live connection ends with it.
  await vi.waitFor(() => expect(passed).toContain("live connection ended"));
  vi.setSystemTime(Date.now() + 200);
  expect((await ask("/", { headers })).status).toBe(401);
});

test("another password, or none for a time, ends every sign-in", async () => {
  const first = await signIn();
  await start("another");
  expect((await ask("/", { headers: first })).status).toBe(401);
  await start(PASSWORD);
  expect((await ask("/", { headers: first })).status).toBe(401);

  const second = await signIn();
  await start("");
  await start(PASSWORD);
  expect((await ask("/", { headers: second })).status).toBe(401);
});

test("with a password, the app answers under any name, and still not to another site's page", async () => {
  const host = "tutor.example:4000";
  expect((await ask("/", { headers: { host } })).status).toBe(401);
  const { cookie } = await signIn({ host, origin: `http://${host}` });
  const from = (origin: string) => ({ host, cookie, origin });
  expect((await ask("/", { headers: from(`http://${host}`) })).status).toBe(200);
  for (const origin of ["http://evil.example", "http://tutor.example", "null"]) {
    expect((await ask("/", { headers: from(origin) })).status).toBe(403);
    expect((await ask("/convex/api/1.52.0/sync", { headers: { ...from(origin), ...LIVE } })).status).toBe(403);
    expect((await give(PASSWORD, from(origin))).status).toBe(403);
  }
});

test("behind an https proxy, the sign-in is sent over https only", async () => {
  const host = "tutor.example";
  const origin = `https://${host}`;
  // The second proxy doesn't say it, and the third is behind another one. The browser does say it.
  for (const said of [{ "x-forwarded-proto": "https" }, {}, { "x-forwarded-proto": "http" }]) {
    const proxied = { host, origin, ...said };
    const [cookie] = (await give(PASSWORD, proxied)).headers["set-cookie"]!;
    expect(cookie).toMatch(/; Secure\b/);
    const headers = { ...proxied, cookie: cookie!.split(";")[0] };
    expect((await ask("/", { headers })).status).toBe(200);
    expect((await ask("/convex/api/1.52.0/sync", { headers: { ...headers, ...LIVE } })).status).toBe(101);
    expect((await ask("/upload?token=a", { method: "POST", headers, body: "book" })).status).toBe(200);
  }
  const plain = { host, origin: `http://${host}`, "x-forwarded-proto": "https" };
  expect((await ask("/", { headers: plain })).status).toBe(403);
});

test.each(["", undefined])("without a password (%j), only localhost and 127.0.0.1 are answered", async (password) => {
  await start(password ?? "");
  for (const host of ["localhost:3000", "127.0.0.1"]) {
    expect((await ask("/", { headers: { host, origin: `http://${host}` } })).body).toBe("The app");
  }
  for (const headers of [{ host: "tutor.example" }, { origin: "http://evil.example" }, { origin: "https://localhost:3000" }]) {
    expect((await ask("/", { headers })).status).toBe(403);
  }
});

test("open to the network without a password, it says so and how to set one under every address, and lets nothing through", async () => {
  await start("", { kind: "no_password" });
  for (const host of ["localhost:3000", "192.168.1.20:3000", "tutor.example"]) {
    for (const url of ["/", "/projects/1", `/file/${"a".repeat(36)}`, "/nothing"]) {
      const { status, body } = await ask(url, { headers: { host } });
      expect([host, url, status]).toEqual([host, url, 503]);
      expect(body).toContain("The app is open to your network without a password");
      expect(body).toContain("PASSWORD=");
      expect(body).toMatch(/(podman|docker) compose up -d --force-recreate/);
    }
    const headers = { host };
    expect((await ask("/upload?token=a", { method: "POST", headers, body: "book" })).status).toBe(503);
    await ask(`/restore/${COPY}`, { method: "POST", headers });
    expect((await ask("/convex/api/1.52.0/sync", { headers: { ...headers, ...LIVE } })).status).not.toBe(101);
    // A page that is still open loads again on this, and then shows the same.
    expect((await ask("/auth/token", { headers })).status).toBe(401);
  }
  expect(passed).toEqual([]);
  expect(restore).not.toHaveBeenCalled();
});

test("while the app can't open, the page says why, and the details and the button come after signing in", async () => {
  await start(PASSWORD, { kind: "update_failed", version: 3, copy: COPY, forOlderConvex: undefined, details: "The message: my secret" });
  const failed = await ask("/");
  expect(failed.status).toBe(503);
  expect(failed.body).toContain("The update to data version 3 didn't finish");
  expect(failed.body).toContain("<button>Open</button>");
  expect(failed.body).not.toContain("my secret");
  expect((await give("wrong")).body).toContain(WRONG);

  const headers = await signIn();
  const details = await ask("/", { headers });
  expect(details.body).toContain("my secret");
  expect(details.body).not.toContain("<input");

  door.show({ kind: "older", version: 1, needs: 2, copy: COPY });
  const older = await ask("/");
  expect(older.body).toContain("This version is older than your data");
  expect(older.body).not.toContain("Restore that backup");
  const refused = await ask(`/restore/${COPY}`, { method: "POST" });
  expect(refused.body).toContain('action="/sign-in?to=%2F"');
  expect(restore).not.toHaveBeenCalled();
  expect((await ask("/", { headers })).body).toContain("Restore that backup");
  await ask(`/restore/${COPY}`, { method: "POST", headers });
  expect(restore.mock.calls).toEqual([[COPY]]);

  // An open page whose sign-in has ended has to tell this from a restart, and shows the form.
  expect((await ask("/auth/token")).status).toBe(401);
  expect((await ask("/auth/token", { headers })).status).toBe(410);

  // Nothing to hide, so nothing to ask for.
  expect((await ask("/")).body).toContain("<h1>Restoring</h1>");
  expect((await ask("/")).body).not.toContain("<input");
});

test("a sign-in stays ended if the new key can't be kept", async () => {
  const headers = await signIn();
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const write = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
    throw new Error("The disk is full.");
  });
  await start("another");
  write.mockRestore();
  log.mockRestore();
  await start(PASSWORD);
  expect((await ask("/", { headers })).status).toBe(401);
});

test("the password is not in what is kept, and an unreadable file or folder doesn't keep the app from starting", async () => {
  const file = path.join(folder, "sign-in.json");
  expect(fs.readFileSync(file, "utf8")).not.toContain(PASSWORD);
  expect(fs.statSync(file).mode & 0o077).toBe(0);
  fs.writeFileSync(file, "{");
  await start(PASSWORD);
  expect((await signIn()).cookie).toBeDefined();

  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const lock = lockWith(PASSWORD, path.join(folder, "missing", "sign-in.json"));
  expect(lock?.give(PASSWORD, false)).toHaveProperty("cookie");
  expect(JSON.stringify(log.mock.calls)).not.toContain(PASSWORD);
  log.mockRestore();
});
