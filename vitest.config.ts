import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  // The page's own files name each other by "@/".
  resolve: { tsconfigPaths: true },
  test: {
    // These have a configuration of their own.
    exclude: [...configDefaults.exclude, "tests/browser/**", "tests/install/**"],
    // Runs tests in a runtime close to the one Convex runs functions in.
    environment: "edge-runtime",
    // Vitest's own is 5 seconds. On GitHub some tests take that long, though a computer that does nothing else needs two.
    testTimeout: 15_000,
    // As the start-up script sets it. The tests answer in its place.
    env: { MODEL_URL: "http://model.invalid", KEY_URL: "http://key.invalid" },
    // convex-test imports the function files itself, so Vitest has to process it.
    server: { deps: { inline: ["convex-test"] } },
  },
});
