// @vitest-environment node
import fs from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { version } from "../package.json";

beforeEach(() => void vi.resetModules());
afterEach(() => void vi.restoreAllMocks());

const COPY = "2026-12-26T07-15-00Z";

/** What each page that names a command says in one of the builds. */
async function pagesOf(isPrivate: boolean) {
  const { existsSync } = fs;
  vi.spyOn(fs, "existsSync").mockImplementation((file) => (String(file).includes("claude-agent-sdk") ? isPrivate : existsSync(file)));
  const { statusPage } = await import("./status");
  const text = (status: Parameters<typeof statusPage>[0]) => statusPage(status).body;
  return {
    goingBack: text({ kind: "update_failed", version: 3, copy: COPY, forOlderConvex: undefined, details: "" }),
    older: text({ kind: "older", version: 1, needs: 2, copy: COPY }),
    olderConvex: text({ kind: "older_convex", copy: COPY, newer: false }),
    missing: text({ kind: "missing", copy: COPY, newer: false }),
  };
}

test("the published build is changed with another compose.yaml, and nothing in it speaks of Claude", async () => {
  const { missing, ...others } = await pagesOf(false);
  for (const page of Object.values(others)) {
    expect(page).toMatch(/<pre>(podman|docker) compose up -d<\/pre>/);
    expect(page).toContain("<code>compose.yaml</code>");
    expect(page).not.toContain("--build");
  }
  expect(missing).toContain("It deletes all of the app's data");
  expect(JSON.stringify({ missing, ...others })).not.toContain("Claude");
});

test("a private build is made again from its folder, and its sign-in to Claude would go with the data", async () => {
  const { missing, ...others } = await pagesOf(true);
  for (const page of Object.values(others)) expect(page).toMatch(/<pre>(podman|docker) compose up -d --build --force-recreate<\/pre>/);
  expect(missing).toContain("the Claude sign-in");
});

test("compose.yaml names the image of this version", () => {
  const [, tag] = /^ {4}image: ghcr\.io\/aaeioua\/socratic-tutor:(\S+)$/m.exec(fs.readFileSync("compose.yaml", "utf8")) ?? [];
  expect(tag).toBe(version);
});
