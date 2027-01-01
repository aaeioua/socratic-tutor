// @vitest-environment node
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openKeyAddress } from "./keyAddress";

const KEY = "sk-or-v1-planted-key";
const setVariable = vi.fn<(name: string, value: string | undefined) => Promise<void>>();
let server: ReturnType<typeof openKeyAddress>;

beforeEach(async () => {
  setVariable.mockReset();
  setVariable.mockResolvedValue();
  server = openKeyAddress(0, "secret", setVariable);
  await new Promise((resolve) => void server.once("listening", resolve));
});
afterEach(() => {
  server.close();
  vi.restoreAllMocks();
});

async function ask(method: string, body?: string, secret = "secret") {
  const { port } = server.address() as AddressInfo;
  return (await fetch(`http://127.0.0.1:${port}`, { method, body, headers: { Authorization: `Bearer ${secret}` } })).status;
}

test("sets the key and takes it away, and no other variable", async () => {
  expect(await ask("PUT", KEY)).toBe(204);
  expect(await ask("DELETE")).toBe(204);
  expect(setVariable.mock.calls).toEqual([["OPENROUTER_API_KEY", KEY], ["OPENROUTER_API_KEY", undefined]]);
});

test("refuses a caller without the secret, and what could set something else", async () => {
  expect(await ask("PUT", KEY, "guess")).toBe(401);
  expect(await ask("DELETE", undefined, "guess")).toBe(401);
  expect(await ask("PUT", 'x"\nMODEL_URL="http://elsewhere')).toBe(400);
  expect(await ask("PUT", "x".repeat(1001))).toBe(400);
  expect(await ask("GET")).toBe(405);
  expect(setVariable).not.toHaveBeenCalled();
});

test("says that it failed, but not with what", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  setVariable.mockRejectedValue(new Error(`Can't set ${KEY}`));
  expect(await ask("PUT", KEY)).toBe(500);
  expect(log.mock.calls.join()).not.toContain(KEY);
});
