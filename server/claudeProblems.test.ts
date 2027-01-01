// @vitest-environment node
import { expect, test, vi } from "vitest";
import type { ModelEvent } from "../convex/model";
import { askClaude } from "./claude";

const script = vi.hoisted(() => ({ messages: [] as unknown[] }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  async *query() {
    yield* script.messages;
  },
}));

const RETURNS = 1_800_000_000;
const limit = (status: string, rateLimitType: string, more = {}) => ({ type: "rate_limit_event", rate_limit_info: { status, resetsAt: RETURNS, rateLimitType, ...more } });
const failed = (error: string) => [
  { type: "assistant", error, message: { id: "a", content: [], model: "m" } },
  { type: "result", is_error: true, result: "" },
];

const answered = [{ type: "assistant", message: { id: "a", content: [{ type: "text", text: "Hi" }], model: "m" } }, { type: "result", is_error: false }];

/** How a request ends if Claude Code reports this. */
const endOf = async (...messages: unknown[]) => (await ask(messages)).end;

/** The same with all that is sent before the end. */
async function ask(messages: unknown[]) {
  const sent: ModelEvent[] = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  script.messages = messages;
  const end = await askClaude({ model: "m", system: "", messages: [{ role: "learner", text: "Hi" }], isThread: false }, new AbortController(), (event) => void sent.push(event));
  return { end, sent };
}

test.each([
  ["five_hour", undefined],
  ["seven_day", undefined],
  ["seven_day_opus", true],
  ["seven_day_sonnet", true],
])("the allowance %s is one model's alone: %s", async (type, onlyModel) => {
  expect(await endOf(limit("rejected", type), ...failed("rate_limit"))).toMatchObject({
    problem: { message: "Your Claude allowance is used up.", until: RETURNS * 1000, onlyModel },
  });
  expect(await endOf(limit("allowed_warning", type), ...answered)).toMatchObject({ type: "done", nearLimit: { until: RETURNS * 1000, onlyModel } });
});

test.each([
  ["overloaded", true],
  ["model_not_found", true],
  ["server_error", undefined],
  ["authentication_failed", undefined],
  ["unknown", undefined],
])("the problem %s is one model's alone: %s", async (error, onlyModel) => {
  const end = await endOf(...failed(error));
  expect(end.type === "problem" && end.problem.onlyModel).toBe(onlyModel);
});

// From the SDK's types. None of these was ever seen.
test.each([
  ["five_hour", "rejected", { overageStatus: "allowed" }, { until: RETURNS * 1000 }],
  ["five_hour", "rejected", { overageStatus: "allowed_warning", isUsingOverage: true }, { until: RETURNS * 1000 }],
  ["seven_day", "allowed", { isUsingOverage: true }, { until: RETURNS * 1000 }],
  ["seven_day_opus", "rejected", { overageStatus: "allowed" }, { until: RETURNS * 1000, onlyModel: true }],
  ["overage", "allowed", {}, { until: undefined }],
])("paid extra usage is told with the answer: %s, %s, %o", async (type, status, more, told) => {
  const { end, sent } = await ask([limit(status, type, more), ...answered]);
  expect(end).toMatchObject({ type: "done" });
  expect(sent).toContainEqual({ type: "extra_usage", ...told });
});

test.each([
  ["rejected", {}],
  ["rejected", { overageStatus: "rejected", isUsingOverage: true }],
  ["allowed", { overageStatus: "allowed", overageEnabled: true }],
])("nothing is told if the plan doesn't use it: %s, %o", async (status, more) => {
  const { sent } = await ask([limit(status, "five_hour", more), ...answered]);
  expect(sent.filter(({ type }) => type === "extra_usage")).toEqual([]);
});
