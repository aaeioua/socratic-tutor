// Puts the cases to the real tutor and says which failed: npm run cases
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "vitest";
import { openModelAddress } from "../server/claude";
import { CASES } from "./cases";
import type { Results } from "./cases";
import { claude, GRADER } from "./grader";
import { isDone, report } from "./report";
import { runCases } from "./runner";
import { openRun, read, versionOf } from "./saved";
import { Ending, why } from "./ending";

const ACCEPTED = path.join(import.meta.dirname, "accepted.json");

// oxlint-disable-next-line vitest/expect-expect -- It fails by throwing an Ending.
test("the tutor", async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(",") : [];
  const unknown = only.filter((id) => !CASES.some((one) => one.id === id));
  if (unknown.length > 0) throw new Ending(`There is no case named ${unknown.join(", ")}.`);
  const cases = CASES.filter(({ id }) => only.length === 0 || only.includes(id));
  const run = openRun<Results[string]>(path.join(import.meta.dirname, "runs"), `tutor ${versionOf(filesUsed(), ...only.toSorted())}`);
  const missing = cases.filter((one) => !isDone(one, run.results[one.id]));
  const kept = cases.length - missing.length;
  if (kept > 0) console.log(`Carrying on with a run that has ${kept} results.`);

  // The same address as in the app, on a port of its own.
  const secret = randomBytes(32).toString("hex");
  const server = openModelAddress(0, secret);
  await new Promise((resolve) => void server.once("listening", resolve));
  process.env.MODEL_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  process.env.MODEL_SECRET = secret;

  const problems = await runCases(missing, run, { ask: claude(GRADER), log: console.log });
  server.close();

  const accepted = fs.existsSync(ACCEPTED) ? read<Results[string]>(ACCEPTED).results : undefined;
  const { text, blocked } = report(run.results, accepted);
  console.log(`\nAll the replies are in ${run.file}\n\n${text}`);
  if (problems.length > 0) throw new Ending(why(problems));
  run.finish();
  if (blocked.length > 0) throw new Ending("This change must not be merged.");
});

/** All that the replies and grades depend on. */
function filesUsed() {
  const code = ["convex", "cases"].flatMap((folder) => fs.readdirSync(folder).map((name) => `${folder}/${name}`));
  const used = code.filter((name) => /(?<!\.test)\.ts$/.test(name));
  return [...used, "server/claude.ts", "sample/judson.json"].toSorted();
}
