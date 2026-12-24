import { defineConfig } from "vitest/config";

/** The tests that need a browser and the whole app. GitHub runs them, not the check. */
export default defineConfig({
  test: {
    include: ["tests/browser/**/*.test.ts"],
    globalSetup: "tests/browser/setup.ts",
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
