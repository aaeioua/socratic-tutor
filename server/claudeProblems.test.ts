// @vitest-environment node
import { expect, test, vi } from "vitest";
import { askClaude } from "./claude";

const script = vi.hoisted(() => ({ messages: [] as unknown[] }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  async *query() {
    yield* script.messages;
  },
}));

const RETURNS = 1_800_000_000;
const limit = (status: string, rateLimitType: string) => ({ type: "rate_limit_event", rate_limit_info: { status, resetsAt: RETURNS, rateLimitType } });
const failed = (error: string) => [
  { type: "assistant", error, message: { id: "a", content: [], model: "m" } },
  { type: "result", is_error: true, result: "" },
];

/** How a request ends if Claude Code reports this. */
async function endOf(...messages: unknown[]) {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  script.messages = messages;
  return await askClaude({ model: "m", system: "", messages: [{ role: "learner", text: "Hi" }], isThread: false }, new AbortController(), () => undefined);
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
  const answered = [{ type: "assistant", message: { id: "a", content: [{ type: "text", text: "Hi" }], model: "m" } }, { type: "result", is_error: false }];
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
