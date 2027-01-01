// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ExtraAllowed } from "../convex/model";
import { planWatch } from "./planUsage";

const SOON = "2027-01-01T17:00:00+00:00";
const LATER = "2027-01-04T06:00:00+00:00";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What Claude Code said of a real plan on 2027-01-01, in short, with other numbers. */
const plan = ({ session = 11, week = 76, isOn = true, ...more }: { session?: number; week?: number; isOn?: boolean } & Record<string, unknown> = {}) => ({
  subscription_type: "pro",
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: session, resets_at: SOON },
    seven_day: { utilization: week, resets_at: LATER },
    seven_day_opus: null,
    seven_day_sonnet: null,
    extra_usage: { is_enabled: isOn, monthly_limit: null },
    ...more,
  },
});
const held = (usage: unknown, model = "claude-sonnet-5-6", allowed: ExtraAllowed[] = []) => planWatch(async () => usage).holds(model, allowed);

test("work in the background goes on while there is room, without extra usage, or without a plan", async () => {
  expect(await held(plan())).toBeUndefined();
  expect(await held(plan({ session: 100, isOn: false }))).toBeUndefined();
  expect(await held(plan({ session: 100, extra_usage: null }))).toBeUndefined();
  expect(await held({ subscription_type: null, rate_limits_available: false, rate_limits: null })).toBeUndefined();
});

test("it waits if an allowance is used up, for the one that returns last", async () => {
  expect(await held(plan({ session: 100 }))).toMatchObject({ isExtra: true, problem: { until: Date.parse(SOON) } });
  expect(await held(plan({ session: 100, week: 100 }))).toMatchObject({ isExtra: true, problem: { until: Date.parse(LATER) } });
});

test("it waits a little before that too, and nothing would have been charged yet", async () => {
  const found = await held(plan({ session: 96 }));
  expect(found).toMatchObject({ problem: { until: Date.parse(SOON) } });
  expect(found?.isExtra).toBeUndefined();
});

test("an allowance of one model holds up that model alone", async () => {
  const opus = { seven_day_opus: { utilization: 100, resets_at: LATER } };
  expect(await held(plan(opus))).toBeUndefined();
  expect(await held(plan(opus), "claude-opus-5-6")).toMatchObject({ isExtra: true, problem: { onlyModel: true } });
  const scoped = { model_scoped: [{ display_name: "Fable", utilization: 100, resets_at: LATER }] };
  expect(await held(plan(scoped))).toBeUndefined();
  expect(await held(plan(scoped), "claude-fable-5-2")).toMatchObject({ isExtra: true });
});

test("a yes counts for the allowance that it was given for, and no other", async () => {
  const yes = [{ until: Date.parse(SOON) }];
  expect(await held(plan({ session: 100 }), undefined, yes)).toBeUndefined();
  expect(await held(plan({ session: 100, week: 100 }), undefined, yes)).toMatchObject({ isExtra: true, problem: { until: Date.parse(LATER) } });
  expect(await held(plan({ session: 100 }), undefined, [{ until: Date.parse(LATER), onlyModel: true }])).toMatchObject({ isExtra: true });
});

test.each([["nothing", undefined], ["no limits", { rate_limits_available: true, rate_limits: null }], ["another form", { rate_limits_available: true, rate_limits: { extra_usage: {} } }]])(
  "it waits if Claude Code says %s",
  async (_, usage) => {
    expect(await held(usage)).toMatchObject({ problem: { message: expect.stringContaining("couldn't find out") as string } });
  },
);

test("Claude Code is asked once a minute, and again at once if that failed", async () => {
  const look = vi.fn<() => Promise<unknown>>(async () => plan());
  const { holds: watch } = planWatch(look);
  await Promise.all([watch("claude-haiku-5-5", []), watch("claude-haiku-5-5", [])]);
  await watch("claude-sonnet-5-6", []);
  expect(look).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  look.mockRejectedValueOnce(new Error("No."));
  expect(await watch("claude-haiku-5-5", [])).toBeDefined();
  expect(await watch("claude-haiku-5-5", [])).toBeUndefined();
  expect(look).toHaveBeenCalledTimes(3);
});

test("how much is used is told for both allowances, or that it isn't known", async () => {
  const use = (usage: unknown) => planWatch(async () => usage).use();
  expect(await use(plan())).toEqual({ fiveHours: { used: 11, returnsAt: Date.parse(SOON) }, week: { used: 76, returnsAt: Date.parse(LATER) } });
  expect(await use(plan({ seven_day: null, extra_usage: null }))).toEqual({ fiveHours: { used: 11, returnsAt: Date.parse(SOON) } });
  await expect(use({ rate_limits_available: false, rate_limits: null })).rejects.toThrow("how much is used");
});
