import { defineConfig } from "vitest/config";

/** The tests that need a browser and the whole app. GitHub runs them, not the check. */
export default defineConfig({
  test: {
    include: ["tests/browser/**/*.test.ts"],
    globalSetup: "tests/browser/setup.ts",
    // They share one copy of the app, and one of them restarts it.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
