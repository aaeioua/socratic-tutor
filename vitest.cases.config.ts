import os from "node:os";
import { defineConfig } from "vitest/config";
import { onlyTheEnding } from "./cases/ending.ts";

/**
 * The cases that a real model answers. They use the developer's Claude
 * allowance, so neither the check nor GitHub runs them.
 */
export default defineConfig({
  test: {
    include: ["cases/*.run.ts"],
    // One test does all the cases, and Claude decides how long that takes.
    testTimeout: 2 * 60 * 60_000,
    disableConsoleIntercept: true,
    reporters: [onlyTheEnding],
    server: { deps: { inline: ["convex-test"] } },
    env: {
      // The app's own sign-in is in its container. This is the one of the `claude` command.
      CLAUDE_HOME: os.homedir(),
      ONLY: process.env.ONLY ?? "",
      TIMES: process.env.TIMES ?? "",
      GRADER: process.env.GRADER ?? "",
    },
  },
});
