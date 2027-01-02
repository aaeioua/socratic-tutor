// @vitest-environment node
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDoor } from "./door";
import { statusPage } from "./status";

const COPY = "2026-12-26T07-15-00Z";
const restore = vi.fn<(copy: string) => void>();
let door: ReturnType<typeof openDoor>;
let url: string;

beforeEach(async () => {
  restore.mockClear();
  door = openDoor(0, { host: "127.0.0.1", port: 1 }, { folder: "", has: { version: 3, convex: 2 }, restore });
  if (!door.server.listening) await once(door.server, "listening");
  url = `http://127.0.0.1:${(door.server.address() as AddressInfo).port}`;
});
afterEach(() => void door.server.close());

const press = (copy: string, headers = {}) =>
  fetch(`${url}/restore/${copy}`, { method: "POST", redirect: "manual", headers });

test("the button restores the Backup on the page, once, and leads back to the page", async () => {
  door.show({ kind: "older", version: 1, needs: 2, copy: COPY });
  expect(await (await fetch(url)).text()).toContain(`action="/restore/${COPY}"`);

  const answer = await press(COPY);
  await press(COPY);

  expect(answer.status).toBe(303);
  expect(answer.headers.get("location")).toBe("/");
  expect(restore.mock.calls).toEqual([[COPY]]);
  expect(await (await fetch(url)).text()).toContain("<h1>Restoring</h1>");
});

test("no other Backup, no other site and no other page can start it", async () => {
  door.show({ kind: "missing", copy: COPY, newer: false });
  await press("2026-12-25T07-15-00Z");
  await press(COPY, { origin: "http://evil.example" });
  await fetch(`${url}/restore/${COPY}`);
  door.show({ kind: "update_failed", version: 2, copy: COPY, forOlderConvex: undefined, details: "" });
  await press(COPY);

  expect(restore).not.toHaveBeenCalled();
});

test("each page says what happened, that nothing is lost and what to do", () => {
  const text = (status: Parameters<typeof statusPage>[0]) =>
    statusPage(status).body.replace(/<style>.*<\/style>/s, "").replaceAll(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ");

  const failed = text({ kind: "update_failed", version: 3, copy: COPY, forOlderConvex: undefined, details: 'Object: {name: "<b>"}' });
  expect(failed).toContain("The update to data version 3 didn't finish. Nothing is lost: a backup was made just before it.");
  expect(failed).toContain("26 December 2026, 07:15 UTC");
  expect(failed).toContain('Object: {name: "&#60;b&#62;"}');
  // Without the Backup, it doesn't speak of one.
  expect(text({ kind: "update_failed", version: 3, copy: undefined, forOlderConvex: undefined, details: "" })).not.toContain("a backup was made");

  expect(text({ kind: "not_backed_up", version: 3, details: "" })).toContain("Nothing is lost: your data is as it was.");
  expect(text({ kind: "restore_failed", copy: COPY, before: undefined, details: "" })).toContain(`Move the folder ${COPY} out of`);
  const halfway = text({ kind: "restore_failed", copy: "2026-12-25T07-15-00Z", before: COPY, details: "" });
  expect(halfway).toContain("To go back to what you had before, restore the backup of that, from 26 December 2026, 07:15 UTC.");
  expect(halfway).toContain("Restore that backup");

  const older = text({ kind: "older", version: 1, needs: 2, copy: COPY });
  expect(older).toContain("This version is older than your data");
  expect(older).toContain("Restore that backup");
  expect(older).toMatch(/since then is lost/);

  const withNewConvex = text({ kind: "update_failed", version: 3, copy: COPY, forOlderConvex: { copy: "2026-12-25T07-15-00Z" }, details: "" });
  expect(withNewConvex).toContain("the last one that it can open, from 25 December 2026, 07:15 UTC. Anything since then is lost to it.");
  const withNothingOlder = text({ kind: "update_failed", version: 3, copy: COPY, forOlderConvex: { copy: undefined }, details: "" });
  expect(withNothingOlder).toContain("that version would have nothing to open");
  expect(withNothingOlder).not.toContain("offers to restore");

  const olderConvex = text({ kind: "older_convex", copy: COPY, newer: true });
  expect(olderConvex).toContain("This version has an older Convex than your data");
  expect(olderConvex).toContain("from 26 December 2026, 07:15 UTC. Anything since then is lost");
  expect(olderConvex).toContain("Restore that backup");
  expect(olderConvex).not.toContain("missing");

  expect(text({ kind: "missing", copy: COPY, newer: false })).toContain("Your data is missing");
  expect(text({ kind: "missing", copy: undefined, newer: false })).not.toContain("Restore that backup");
});

test("a stored file is only ever a book or a picture, whatever it was sent as", async () => {
  const page = { "content-type": "text/html" };
  const convex = http.createServer((req, res) => res.writeHead(200, page).end(req.url)).listen(0, "127.0.0.1");
  await once(convex, "listening");
  const behind = { host: "127.0.0.1", port: (convex.address() as AddressInfo).port };
  const open = openDoor(0, behind, { folder: "", has: { version: 3, convex: 2 }, restore });
  open.openTo({ host: "127.0.0.1", port: 1 });
  if (!open.server.listening) await once(open.server, "listening");
  const id = "a".repeat(36);
  const got = async (kind: string, then = "") => {
    const answer = await fetch(`http://127.0.0.1:${(open.server.address() as AddressInfo).port}/${kind}/${id}${then}`);
    const { headers } = answer;
    const saved = headers.get("content-disposition");
    return [await answer.text(), headers.get("content-type"), headers.get("x-content-type-options"), ...(saved ? [saved] : [])];
  };
  try {
    expect(await got("photo")).toEqual([`/api/storage/${id}`, "image/jpeg", "nosniff"]);
    const book = [`/api/storage/${id}`, "application/pdf", "nosniff"];
    expect(await got("file")).toEqual(book);
    // To be saved under a name, whatever is in that.
    const name = encodeURIComponent(`Käse's "A/B"; (2)\r\nX: y.pdf`);
    const saved = "K%C3%A4se%27s%20%22A%2FB%22%3B%20%282%29%0D%0AX%3A%20y.pdf";
    expect(await got("file", `?save=${name}`)).toEqual([...book, `attachment; filename*=UTF-8''${saved}`]);
    expect(await got("file", "?save=%")).toEqual([...book, "attachment"]);
    // A text or a saved page is only ever saved, never shown.
    for (const name of ["Notes.md", "Notes.txt", "Page.html"]) {
      expect(await got("file", `?save=${name}`)).toEqual([book[0], "text/plain", "nosniff", `attachment; filename*=UTF-8''${name}`]);
    }
    expect(await got("file", "?save=Book.epub")).toEqual([book[0], "application/epub+zip", "nosniff", "attachment; filename*=UTF-8''Book.epub"]);
    expect(await got("file", "?save=Notes.exe")).toEqual([...book, "attachment; filename*=UTF-8''Notes.exe"]);
  } finally {
    open.server.close();
    convex.close();
  }
});
