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
          provide: { browser: "firefox" as const },
          include: ["tests/install/**/*.test.ts"],
          // An empty Convex can take more than a minute to load the tables.
          testTimeout: 10 * 60_000,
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
          // Several times what the longest take, because GitHub's computers can be twice as slow from one run to the next.
          testTimeout: 90_000,
          hookTimeout: 30_000,
          // Vitest's own is one second, and a press can take longer to show, above all in Firefox on GitHub.
          expect: { poll: { timeout: 10_000 } },
          sequence: { groupOrder: 2 },
        },
      })),
    ],
  },
});
