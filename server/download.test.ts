// @vitest-environment node
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDoor } from "./door";
import { lockWith } from "./lock";

const COPY = "2026-12-26T07-15-00Z";
const OLDER = "2026-12-25T07-15-00Z";
const PASSWORD = "a $b # c";
// More than a connection holds on its way.
const LARGE = 30_000_000;

let folder: string;
let door: ReturnType<typeof openDoor>;

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-download-"));
  fs.mkdirSync(path.join(folder, "files"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await open();
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true });
});

async function open(password = "") {
  const lock = lockWith(password, path.join(folder, "sign-in.json"));
  door = openDoor(0, { host: "127.0.0.1", port: 1 }, { folder, has: { version: 3, convex: 2 }, restore: () => undefined }, lock);
  door.openTo({ host: "127.0.0.1", port: 1 });
  if (!door.server.listening) await once(door.server, "listening");
}

function close() {
  door.server.close();
  door.server.closeAllConnections();
}

const hash = (content: string | Buffer) => createHash("sha256").update(content);

/** Puts a Backup in the folder, as server/backup.ts leaves it. */
function keep(copy: string, files: (string | Buffer)[]) {
  fs.mkdirSync(path.join(folder, copy));
  const listed = files.map((content, i) => {
    fs.writeFileSync(stored(content), content);
    return { _id: `file${i}`, _creationTime: 1, sha256: hash(content).digest("base64"), size: Buffer.byteLength(content) };
  });
  fs.writeFileSync(path.join(folder, copy, "data.zip"), "all the tables");
  fs.writeFileSync(path.join(folder, copy, "files.json"), JSON.stringify(listed));
  fs.writeFileSync(path.join(folder, copy, "needs.json"), "3");
}

const stored = (content: string | Buffer) => path.join(folder, "files", hash(content).digest("hex"));

/** Sends what the page sends, and gives the answer as soon as it begins. */
function post(url: string, headers: http.OutgoingHttpHeaders = {}) {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const { port } = door.server.address() as AddressInfo;
    const options = { host: "127.0.0.1", port, path: url, method: "POST", agent: false };
    http.request({ ...options, headers: { host: "localhost:3000", ...headers } }, resolve).on("error", reject).end();
  });
}

async function bodyOf(answer: http.IncomingMessage) {
  const parts: Buffer[] = [];
  for await (const part of answer as AsyncIterable<Buffer>) parts.push(part);
  return Buffer.concat(parts);
}

const list = async () => JSON.parse((await bodyOf(await post("/backups"))).toString()) as unknown;

test("a Backup comes as one zip, laid out like the backups folder, with each stored file it needs once", async () => {
  keep(OLDER, ["Topology"]);
  keep(COPY, ["Algebra", "Algebra", "Käse"]);

  const answer = await post(`/backups/${COPY}`);
  const body = await bodyOf(answer);

  expect(answer.headers["content-disposition"]).toBe(`attachment; filename="socratic-tutor-backup-${COPY}.zip"`);
  expect(answer.headers["content-length"]).toBe(String(body.length));
  const inside = Object.entries(unzipSync(body)).map(([name, content]) => [name, Buffer.from(content).toString()]);
  expect(Object.fromEntries(inside)).toEqual({
    [`${COPY}/data.zip`]: "all the tables",
    [`${COPY}/files.json`]: fs.readFileSync(path.join(folder, COPY, "files.json"), "utf8"),
    [`${COPY}/needs.json`]: "3",
    [`files/${hash("Algebra").digest("hex")}`]: "Algebra",
    [`files/${hash("Käse").digest("hex")}`]: "Käse",
  });
});

test("the list has the newest first, each with its time and the size of its download", async () => {
  keep(OLDER, []);
  keep(COPY, ["Algebra"]);
  vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z"), toFake: ["Date"] });
  const sizeOf = async (copy: string) => (await bodyOf(await post(`/backups/${copy}`))).length;

  expect(await list()).toEqual({
    last: Date.parse("2026-12-26T07:15:00Z"),
    copies: [
      { name: COPY, time: Date.parse("2026-12-26T07:15:00Z"), size: await sizeOf(COPY) },
      { name: OLDER, time: Date.parse("2026-12-25T07:15:00Z"), size: await sizeOf(OLDER) },
    ],
    notRestored: null,
  });

  // One that was made while the clock was ahead isn't the last.
  vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
  expect(await list()).toMatchObject({ last: Date.parse("2026-12-25T07:15:00Z") });
  // Unless there is no other.
  vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
  expect(await list()).toMatchObject({ last: Date.parse("2026-12-26T07:15:00Z") });
});

test("without any Backup, the list is empty", async () => {
  expect(await list()).toEqual({ last: null, copies: [], notRestored: null });
});

test.each<[string, () => void]>([
  ["is missing", () => fs.rmSync(stored("Algebra"))],
  ["was cut short", () => fs.writeFileSync(stored("Algebra"), "Alg")],
])("a Backup of which a stored file %s is listed without a size, and its download says so", async (_what, spoil) => {
  keep(COPY, ["Algebra"]);
  spoil();

  expect(await list()).toMatchObject({ copies: [{ name: COPY, size: null }] });
  const answer = await post(`/backups/${COPY}`);
  expect(answer.statusCode).toBe(404);
  expect(answer.headers["content-disposition"]).toBeUndefined();
  expect((await bodyOf(answer)).toString()).toContain("That backup can't be downloaded");
});

test.each(["2026-12-24T07-15-00Z", "files", "..", "%2e%2e", `${COPY}.partial`])("%s is no Backup to download", async (name) => {
  keep(COPY, []);
  fs.renameSync(path.join(folder, COPY), path.join(folder, `${COPY}.partial`));

  const answer = await post(`/backups/${name}`);
  await bodyOf(answer);

  expect(answer.statusCode).toBeGreaterThanOrEqual(400);
  expect(answer.headers["content-disposition"]).toBeUndefined();
});

test.each<[string, () => void]>([
  ["the Backup is removed", () => {
    fs.rmSync(path.join(folder, COPY), { recursive: true });
    fs.rmSync(path.join(folder, "files"), { recursive: true });
  }],
  ["a file isn't what it was", () => fs.writeFileSync(stored("Algebra"), "Blgebra")],
])("if %s during the download, it breaks off", async (_what, spoil) => {
  keep(COPY, [Buffer.alloc(LARGE, "a"), "Algebra"]);

  const answer = await post(`/backups/${COPY}`);
  expect(answer.statusCode).toBe(200);
  spoil();

  await expect(bodyOf(answer)).rejects.toThrow("aborted");
});

test("with a password, the list and a download need the sign-in", async () => {
  close();
  await open(PASSWORD);
  keep(COPY, ["Algebra"]);
  for (const url of ["/backups", `/backups/${COPY}`]) {
    const answer = await post(url);
    expect([url, answer.statusCode]).toEqual([url, 401]);
    expect((await bodyOf(answer)).toString()).not.toContain(COPY + '"');
  }
  const { port } = door.server.address() as AddressInfo;
  const body = new URLSearchParams({ password: PASSWORD });
  const signIn = await fetch(`http://127.0.0.1:${port}/sign-in`, { method: "POST", body, redirect: "manual" });
  const cookie = signIn.headers.get("set-cookie")!.split(";")[0];
  for (const url of ["/backups", `/backups/${COPY}`]) {
    const answer = await post(url, { cookie });
    await bodyOf(answer);
    expect([url, answer.statusCode]).toEqual([url, 200]);
  }
});

test("another site's page can start neither", async () => {
  keep(COPY, ["Algebra"]);
  for (const url of ["/backups", `/backups/${COPY}`]) {
    for (const origin of ["http://evil.example", "null"]) {
      const answer = await post(url, { origin });
      await bodyOf(answer);
      expect([url, origin, answer.statusCode]).toEqual([url, origin, 403]);
    }
    // A link or a picture on another site doesn't say where it is from, so the address alone gives nothing.
    const { port } = door.server.address() as AddressInfo;
    expect((await fetch(`http://127.0.0.1:${port}${url}`)).headers.get("content-type") ?? "").not.toMatch(/zip|json/);
  }
});
