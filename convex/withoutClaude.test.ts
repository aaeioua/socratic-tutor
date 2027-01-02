// What the published build does with data from a private one, in which Claude did the work.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { GOOD_KEY } from "../tests/fakeOpenRouter";
import { onOpenRouter } from "../tests/onOpenRouter";
import { api } from "./_generated/api";

const NOW = Date.UTC(2027, 0, 1, 12);
const NOT_HERE = { message: expect.stringContaining("This install can't use Claude.") as string, ofKey: true };
const SIGNED_OUT = { message: "The app isn't signed in to Claude. In the app's folder, run:", command: "podman compose exec app claude-login" };

beforeEach(() => void vi.useFakeTimers({ now: NOW }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A Learner whom Claude answers in this way, before the data goes to an install without it. */
async function onClaude(...steps: Step[]) {
  const answer = vi.fn<() => Step[]>(() => steps);
  const app = await onOpenRouter({ key: null, claude: { answer } });
  return { ...app, answer, move: () => void vi.stubEnv("WITHOUT_CLAUDE", "yes") };
}

test("a message that waited for a sign-in to Claude stays, and leads to Models instead", async () => {
  const app = await onClaude(SIGNED_OUT);
  await app.hears("My question");
  app.move();
  expect((await app.read()).at(-1)).toMatchObject({ shown: "My question", problem: NOT_HERE });
  expect(JSON.stringify(await app.read())).not.toContain("claude-login");
});

test("nobody is asked about paid extra usage, and nothing is sent to Claude", async () => {
  const app = await onClaude({ extraUsage: { until: NOW + 3 * 60 * 60_000 } }, judged("other"), "Hello.");
  await app.hears("Before");
  expect(await app.learner.query(api.extraUsage.get)).toHaveLength(1);
  app.move();
  app.answer.mockClear();
  expect(await app.learner.query(api.extraUsage.get)).toEqual([]);
  expect(await app.hears("After")).toMatchObject({ shown: "After", problem: NOT_HERE });
  expect(app.answer).not.toHaveBeenCalled();
  expect((await app.learner.query(api.spending.get)).claude).toBeUndefined();
  expect(await app.learner.action(api.modelSettings.offered)).toEqual([]);
  expect(await app.learner.action(api.access.check, { resume: true })).toEqual({ problem: NOT_HERE });
});

test("every page says it while any job is set to Claude, and no longer once none is", async () => {
  const app = await onClaude("Hello.");
  app.move();
  expect(await app.notice()).toMatchObject({ isOnClaude: false, usesClaude: false, problem: NOT_HERE });
  await app.save(GOOD_KEY);
  await app.choose("tutoring", "z-ai/glm-5.3");
  expect((await app.notice()).problem).toEqual(NOT_HERE);
  await app.pick("openrouter");
  expect((await app.notice()).problem).toBeUndefined();
});

test("a job that went on with another model can't be changed back to Claude", async () => {
  const app = await onClaude("Hello.");
  await app.save(GOOD_KEY);
  await app.learner.action(api.continuing.goOn, { project: app.project, job: "tutoring", provider: "openrouter", model: "anthropic/claude-sonnet-5.6" });
  expect(await app.learner.query(api.continuing.changes, {})).toHaveLength(1);
  app.move();
  expect(await app.learner.query(api.continuing.changes, {})).toEqual([]);
});
