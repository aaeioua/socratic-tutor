// @vitest-environment node
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { Access, OfferedModel } from "../convex/model";

// Claude Code itself answers here, about a sign-in that is made up. It doesn't use the network.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-test-"));
const DAY = 24 * 60 * 60_000;
const command = expect.stringMatching(/^(podman|docker) compose exec app claude-login$/) as string;
const signedOut = {
  problem: { message: "The app isn't signed in to Claude. In the app's folder, run:", command },
};

let server: Server;

beforeAll(async () => {
  vi.stubEnv("CLAUDE_HOME", home);
  const { openModelAddress } = await import("./claude");
  server = openModelAddress(0, "secret");
  await new Promise((resolve) => void server.once("listening", resolve));
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true });
});

/** As `claude-login` does. */
function signIn(endsAt?: number) {
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  const claudeAiOauth = {
    accessToken: "made-up",
    refreshToken: "made-up",
    expiresAt: Date.now() + DAY / 24,
    refreshTokenExpiresAt: endsAt,
    scopes: ["user:inference", "user:profile"],
    subscriptionType: "pro",
  };
  fs.writeFileSync(path.join(home, ".claude/.credentials.json"), JSON.stringify({ claudeAiOauth }));
}

async function access() {
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://localhost:${port}`, { headers: { Authorization: "Bearer secret" } });
  return (await response.json()) as Access;
}

test("nobody has signed in", async () => {
  expect(await access()).toEqual(signedOut);
});

test("a sign-in that ends in more than three days needs nothing", async () => {
  signIn(Date.now() + 3 * DAY + 60_000);
  expect(await access()).toBeNull();
});

test("in the last three days only the end and the command are given, until the Learner signs in again", async () => {
  const endsAt = Date.now() + 3 * DAY - 60_000;
  signIn(endsAt);
  expect(await access()).toEqual({ endsAt, command });

  signIn(Date.now() + 28 * DAY);
  expect(await access()).toBeNull();
});

test("a sign-in that has ended is the same as none", async () => {
  signIn(Date.now() - 60_000);
  expect(await access()).toEqual(signedOut);
});

test("a sign-in without a date needs nothing", async () => {
  signIn();
  expect(await access()).toBeNull();
});

test("the models are listed once each with their levels, without a sign-in, and the app's own are among them", async () => {
  fs.rmSync(path.join(home, ".claude"), { recursive: true, force: true });
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://localhost:${port}/models`, { headers: { Authorization: "Bearer secret" } });
  const models = (await response.json()) as OfferedModel[];
  const names = models.map(({ model }) => model);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toEqual(expect.arrayContaining(["claude-sonnet-5-6", "claude-haiku-5-5"]));
  for (const { levels } of models.filter(({ model }) => /sonnet|haiku/.test(model))) {
    expect(levels).toEqual(expect.arrayContaining(["low", "high"]));
  }
});
