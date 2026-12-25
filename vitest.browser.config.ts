import { defineConfig } from "vitest/config";

/** The tests that need a browser and the whole app. GitHub runs them, not the check. */
export default defineConfig({
  test: {
    // Once for both browsers.
    globalSetup: "tests/browser/setup.ts",
    // They share one copy of the app, and one of them restarts it.
    fileParallelism: false,
    projects: (["firefox", "chrome"] as const).map((browser) => ({
      test: {
        name: browser,
        provide: { browser },
        include: ["tests/browser/**/*.test.ts"],
        testTimeout: 30_000,
        hookTimeout: 30_000,
      },
    })),
  },
});
