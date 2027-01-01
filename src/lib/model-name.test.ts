import { expect, test } from "vitest";
import { modelName } from "./model-name";

test.each([
  ["claude-sonnet-5-6", "Sonnet 5.6"],
  ["claude-fable-5", "Fable 5"],
  ["claude-haiku-4-5-20251001", "Haiku 4.5 (20251001)"],
  ["claude-opus-5-20260401", "Opus 5 (20260401)"],
  ["claude-opus-5-6[1m]", "Opus 5.6 ([1m])"],
  ["qwen3:8b", "qwen3:8b"],
  ["anthropic/claude-sonnet-5.6", "Sonnet 5.6 (OpenRouter)"],
  ["anthropic/claude-opus-5", "Opus 5 (OpenRouter)"],
  ["z-ai/glm-5.3", "z-ai/glm-5.3"],
  ["free", "Free models (OpenRouter)"],
])("%s is shown as %s", (model, name) => {
  expect(modelName(model)).toBe(name);
});
