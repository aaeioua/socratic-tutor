// @vitest-environment node
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDoor } from "./door";
import { lockWith } from "./lock";

const COPY = "2026-12-26T07-15-00Z";
const PASSWORD = "a $b # c";
const TIME = Date.parse("2026-12-26T07:15:00Z");
const NOWHERE = { host: "127.0.0.1", port: 1 };

let folder: string;
let door: ReturnType<typeof openDoor>;
const restore = vi.fn<(copy: string, from?: string) => void>();

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-restore-"));
  restore.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await open();
});
afterEach(() => {
  close();
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true });
});

async function open({ password = "", behind = NOWHERE } = {}) {
  const lock = lockWith(password, path.join(folder, "sign-in.json"));
  door = openDoor(0, behind, { folder, has: { version: 3, convex: 2 }, restore }, lock);
  door.openTo(behind);
  if (!door.server.listening) await once(door.server, "listening");
}

function close() {
  door.server.close();
  door.server.closeAllConnections();
}

const hash = (content: string) => createHash("sha256").update(content);
const nameOf = (content: string) => `files/${hash(content).digest("hex")}`;
const TABLES = { "_tables/documents.jsonl": new TextEncoder().encode('{"name":"projects"}\n'.repeat(1000)) };
const bytes = (text: string) => new TextEncoder().encode(text);

/** What is in a Backup with this one stored file. */
function contentsOf(content = "Algebra", needs = "3"): Record<string, Uint8Array> {
  const listed = [{ _id: "file1", _creationTime: 1, sha256: hash(content).digest("base64"), size: content.length }];
  return {
    [`${COPY}/data.zip`]: zipSync(TABLES),
    [`${COPY}/files.json`]: bytes(JSON.stringify(listed)),
    [`${COPY}/needs.json`]: bytes(needs),
    [nameOf(content)]: bytes(content),
  };
}

function keep(contents: Record<string, Uint8Array>) {
  for (const [name, content] of Object.entries(contents)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), content);
  }
}

const zipped = (contents: Record<string, Uint8Array>) => Buffer.from(zipSync(contents, { level: 0 }));
const address = () => `http://127.0.0.1:${(door.server.address() as AddressInfo).port}`;
const send = (method: string, url: string, body?: Buffer, headers: Record<string, string> = {}) =>
  fetch(`${address()}${url}`, { method, body: body && new Uint8Array(body), headers, redirect: "manual" });
const upload = (body: Buffer, headers = {}) => send("PUT", "/backups", body, headers);
const messageIn = async (answer: Response) => ((await answer.json()) as { message: string }).message;
/** Everything in the folder, so that nothing left over goes unseen. */
const everything = () => fs.readdirSync(folder, { recursive: true, encoding: "utf8" }).toSorted();

test("a Backup in the folder is restored, once, and every page is told to load again", async () => {
  keep(contentsOf());

  expect((await send("POST", `/backups/${COPY}/restore`)).status).toBe(202);
  await send("POST", `/backups/${COPY}/restore`);

  expect(restore.mock.calls).toEqual([[COPY, undefined]]);
  expect((await send("GET", "/auth/token")).status).toBe(410);
  const page = await send("GET", "/projects/a/threads/b");
  expect(page.status).toBe(503);
  expect(await page.text()).toContain("<h1>Restoring</h1>");
});

test("while it is restored, nothing that was under way goes on, and nothing new gets through", async () => {
  const taken: string[] = [];
  let sockets = 0;
  const behind = http.createServer((req) => void taken.push(req.url ?? ""));
  behind.on("upgrade", (_req, socket) => {
    sockets++;
    socket.on("error", () => undefined).on("end", () => {
      sockets--;
      socket.end();
    });
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    socket.resume();
  });
  await once(behind.listen(0, "127.0.0.1"), "listening");
  close();
  await open({ behind: { host: "127.0.0.1", port: (behind.address() as AddressInfo).port } });
  keep(contentsOf());
  const { port } = door.server.address() as AddressInfo;
  const headers = { connection: "Upgrade", upgrade: "websocket", host: "localhost" };
  const live = http.request({ host: "127.0.0.1", port, path: "/convex/api/1.52.0/sync", headers }).end();
  const [, socket] = (await once(live, "upgrade")) as [unknown, NodeJS.ReadWriteStream];
  socket.on("error", () => undefined);
  const sending = send("POST", "/upload?token=a", Buffer.from("half a book")).then(
    () => "answered",
    () => "broken off",
  );
  await expect.poll(() => [taken.length, sockets]).toEqual([1, 1]);

  await send("POST", `/backups/${COPY}/restore`);

  expect(await sending).toBe("broken off");
  await expect.poll(() => sockets).toBe(0);
  expect((await send("POST", "/upload?token=a", Buffer.from("more"))).status).toBe(303);
  expect(taken).toHaveLength(1);
  behind.close();
  behind.closeAllConnections();
});

test("a downloaded Backup is taken, says when it was made, and is restored from its own place", async () => {
  keep(contentsOf());
  const downloaded = Buffer.from(await (await send("POST", `/backups/${COPY}`)).arrayBuffer());
  for (const name of fs.readdirSync(folder)) fs.rmSync(path.join(folder, name), { recursive: true });

  const answer = await upload(downloaded);
  const { id, time } = (await answer.json()) as { id: string; time: number };

  expect(time).toBe(TIME);
  expect(restore).not.toHaveBeenCalled();
  expect((await send("POST", `/backups/uploaded/${id}/restore`)).status).toBe(202);
  const [copy, from] = restore.mock.calls[0]!;
  expect(copy).toBe(COPY);
  const inside = fs.readdirSync(from!, { recursive: true, encoding: "utf8" }).filter((name) => fs.statSync(path.join(from!, name)).isFile());
  const expected = Object.fromEntries(Object.entries(unzipSync(downloaded)).map(([name, content]) => [name, Buffer.from(content)]));
  expect(Object.fromEntries(inside.map((name) => [name, fs.readFileSync(path.join(from!, name))]))).toEqual(expected);
});

test("one that was packed again by another program is taken too", async () => {
  expect((await upload(Buffer.from(zipSync(contentsOf(), { level: 9 })))).status).toBe(200);
});

test("an upload that isn't used is removed", async () => {
  const before = everything();
  const { id } = (await (await upload(zipped(contentsOf()))).json()) as { id: string };
  // Another takes its place.
  const second = (await (await upload(zipped(contentsOf()))).json()) as { id: string };
  expect(await messageIn(await send("POST", `/backups/uploaded/${id}/restore`))).toContain("Choose the file again");

  await send("DELETE", `/backups/uploaded/${second.id}`);

  expect(everything()).toEqual(before);
  expect((await send("POST", `/backups/uploaded/${second.id}/restore`)).status).toBe(422);
  expect(restore).not.toHaveBeenCalled();
});

const ALGEBRA = nameOf("Algebra");
const changed = (change: (contents: Record<string, Uint8Array>) => void) => () => {
  const contents = contentsOf();
  change(contents);
  return zipped(contents);
};

test.each<[string, () => Buffer, string]>([
  ["isn't a zip", () => Buffer.from("My notes"), "isn't a backup"],
  ["is empty", () => Buffer.alloc(0), "isn't a backup"],
  ["is another zip", () => zipped({ "notes.txt": bytes("My notes") }), "isn't a backup"],
  ["was cut off", () => zipped(contentsOf()).subarray(0, -40), "isn't a backup"],
  ["has a stored file that changed", changed((all) => (all[ALGEBRA] = bytes("Blgebra"))), "damaged"],
  ["lacks a stored file", changed((all) => delete all[ALGEBRA]), "damaged"],
  ["has damaged tables", changed((all) => all[`${COPY}/data.zip`]!.fill(0, 60, 70)), "damaged"],
  ["has no tables in it", changed((all) => (all[`${COPY}/data.zip`] = zipSync({ a: bytes("b") }))), "damaged"],
  ["has a list that says nothing", changed((all) => (all[`${COPY}/files.json`] = bytes("{}"))), "damaged"],
  ["doesn't say its version", changed((all) => (all[`${COPY}/needs.json`] = bytes('"?"'))), "damaged"],
  ["is from a newer Convex", changed((all) => (all[`${COPY}/convex.json`] = bytes("3"))), "newer version of Convex"],
  ["needs a newer version", changed((all) => (all[`${COPY}/needs.json`] = bytes("4"))), "newer version of the app"],
  [
    "has one byte that isn't right",
    () => {
      const whole = zipped(contentsOf());
      whole[whole.indexOf("Algebra")]! ^= 1;
      return whole;
    },
    "damaged",
  ],
])("a file that %s is refused with the reason, and nothing is left of it", async (_what, make, reason) => {
  const before = everything();

  const answer = await upload(make());

  expect(answer.status).toBe(422);
  expect(await messageIn(answer)).toContain(reason);
  expect(everything()).toEqual(before);
});

test("nothing is written outside an upload's own place, whatever names are in it", async () => {
  const before = everything();
  const beside = fs.readdirSync(path.dirname(folder)).length;
  const evil = Object.fromEntries(
    ["../evil", "../../evil", `${COPY}/../../evil`, "/tmp/socratic-tutor-evil", "files/../../evil", `${COPY}/evil`, String.raw`..\evil`].map((name) => [name, bytes("evil")]),
  );

  const { id } = (await (await upload(zipped({ ...evil, ...contentsOf() }))).json()) as { id: string };

  expect(everything().filter((name) => name.includes("evil"))).toEqual([]);
  expect(fs.readdirSync(path.dirname(folder)).length).toBe(beside);
  expect(fs.existsSync("/tmp/socratic-tutor-evil")).toBe(false);
  await send("DELETE", `/backups/uploaded/${id}`);
  expect(everything()).toEqual(before);
});

test("an upload that breaks off leaves nothing", async () => {
  const before = everything();
  const { port } = door.server.address() as AddressInfo;
  const headers = { host: "localhost", "content-length": 1_000_000 };
  const sending = http.request({ host: "127.0.0.1", port, path: "/backups", method: "PUT", headers }).on("error", () => undefined);
  sending.write("half of it");
  await expect.poll(everything).not.toEqual(before);

  sending.destroy();

  await expect.poll(everything).toEqual(before);
});

test.each<[string, () => void, string]>([
  ["was removed", () => fs.rmSync(path.join(folder, COPY), { recursive: true }), "isn't in the folder any more"],
  ["needs a newer version", () => fs.writeFileSync(path.join(folder, COPY, "needs.json"), "4"), "newer version of the app"],
  ["is from a newer Convex", () => fs.writeFileSync(path.join(folder, COPY, "convex.json"), "3"), "newer version of Convex"],
  ["lacks a stored file", () => fs.rmSync(path.join(folder, ALGEBRA)), "damaged"],
  ["has damaged tables", () => fs.truncateSync(path.join(folder, COPY, "data.zip"), 50), "damaged"],
])("a Backup in the folder that %s is refused, and the app stays open", async (_what, spoil, reason) => {
  keep(contentsOf());
  spoil();

  const answer = await send("POST", `/backups/${COPY}/restore`);

  expect(answer.status).toBe(422);
  expect(await messageIn(answer)).toContain(reason);
  expect(restore).not.toHaveBeenCalled();
  expect((await send("POST", "/backups")).status).toBe(200);
});

test("a restore that is called off while the Backup is checked doesn't begin", async () => {
  // Large enough that checking it takes longer than calling it off.
  const contents = contentsOf();
  contents[`${COPY}/data.zip`] = zipSync({ ...TABLES, "pages/documents.jsonl": new Uint8Array(400_000_000) }, { level: 1 });
  keep(contents);
  const calledOff = new AbortController();
  const asking = fetch(`${address()}/backups/${COPY}/restore`, { method: "POST", signal: calledOff.signal }).catch(() => undefined);
  await new Promise((resolve) => void setTimeout(resolve, 30));

  calledOff.abort();
  await asking;
  await new Promise((resolve) => void setTimeout(resolve, 1500));

  expect(restore).not.toHaveBeenCalled();
  expect((await send("POST", "/backups")).status).toBe(200);
});

test("once the app is open again, the list says why nothing was replaced", async () => {
  keep(contentsOf());
  await send("POST", `/backups/${COPY}/restore`);
  const listed = async () => (await (await send("POST", "/backups")).json()) as unknown;

  door.openTo(NOWHERE, { copy: COPY, isBackedUp: false, details: "The disk is full." });
  expect(await listed()).toMatchObject({ notRestored: { time: TIME, isBackedUp: false, details: "The disk is full." } });

  door.openTo(NOWHERE);
  expect(await listed()).toMatchObject({ notRestored: null });
});

test("without the sign-in, or from another site's page, nothing can be restored or uploaded", async () => {
  keep(contentsOf());
  const tries = [["PUT", "/backups", zipped(contentsOf())], ["POST", `/backups/${COPY}/restore`], ["DELETE", "/backups/uploaded/a"]] as const;
  for (const [method, url, body] of tries) {
    for (const origin of ["http://evil.example", "null"]) {
      expect((await send(method, url, body, { origin })).status).toBe(403);
    }
  }
  close();
  await open({ password: PASSWORD });
  const before = everything();
  for (const [method, url, body] of tries) expect((await send(method, url, body)).status).toBe(401);
  expect(everything()).toEqual(before);
  expect(restore).not.toHaveBeenCalled();

  const signedIn = await send("POST", "/sign-in", Buffer.from(new URLSearchParams({ password: PASSWORD }).toString()));
  const cookie = signedIn.headers.get("set-cookie")!.split(";")[0]!;
  expect((await upload(zipped(contentsOf()), { cookie })).status).toBe(200);
  expect((await send("POST", `/backups/${COPY}/restore`, undefined, { cookie })).status).toBe(202);
});

test("a page that slept through a restore can tell, but not after one that replaced nothing", async () => {
  const behind = http.createServer((_req, res) => res.end("{}"));
  await once(behind.listen(0, "127.0.0.1"), "listening");
  const app = { host: "127.0.0.1", port: (behind.address() as AddressInfo).port };
  close();
  await open({ behind: app });
  keep(contentsOf());
  const said = async () => (await send("GET", "/auth/token")).headers.get("x-last-restore");
  expect(await said()).toBe("");

  await send("POST", `/backups/${COPY}/restore`);
  door.openTo(app, { copy: COPY, isBackedUp: false, details: "" });
  expect(await said()).toBe("");

  await send("POST", `/backups/${COPY}/restore`);
  door.openTo(app);
  expect(await said()).not.toBe("");
  behind.close();
  behind.closeAllConnections();
});
