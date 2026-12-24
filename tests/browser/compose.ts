import { execFileSync } from "node:child_process";
import { APP_URL } from "./app";

const files = ["compose.yaml", "compose.override.yaml", "tests/browser/compose.yaml"];

/** Runs Compose on the tests' own copy of the app. */
export function compose(...args: string[]) {
  const engine = process.env.CONTAINER_ENGINE ?? "podman";
  const chosen = files.flatMap((file) => ["-f", file]);
  execFileSync(engine, ["compose", "-p", "socratic-tutor-test", ...chosen, ...args], {
    stdio: "inherit",
    env: { ...process.env, PORT: new URL(APP_URL).port },
  });
}
