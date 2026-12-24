import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Runs tests in a runtime close to the one Convex runs functions in.
    environment: "edge-runtime",
    // convex-test imports the function files itself, so Vitest has to process it.
    server: { deps: { inline: ["convex-test"] } },
  },
});
