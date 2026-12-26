import { defineConfig } from "vitest/config";

/** The tests that need the whole app, most of them in a browser. GitHub runs them, not the check. */
export default defineConfig({
  test: {
    // Once for all of them.
    globalSetup: "tests/browser/setup.ts",
    // They share one copy of the app, and one of them restarts it.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "install",
          include: ["tests/install/**/*.test.ts"],
          testTimeout: 5 * 60_000,
          hookTimeout: 60_000,
          // Before the others, while nothing else changes the data. Vitest runs 0 last.
          sequence: { groupOrder: 1 },
        },
      },
      ...(["firefox", "chrome"] as const).map((browser) => ({
        test: {
          name: browser,
          provide: { browser },
          include: ["tests/browser/**/*.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 30_000,
          sequence: { groupOrder: 2 },
        },
      })),
    ],
  },
});
