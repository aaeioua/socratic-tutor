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
import type { Ask } from "./grader";
import { hasChanged, report, TRIES } from "./report";
import { isDone, runCases } from "./runner";
import { openRun, read, versionOf } from "./saved";
import { Ending, why } from "./ending";
import { LEARNER } from "./whole";

const ACCEPTED = path.join(import.meta.dirname, "accepted.json");

// oxlint-disable-next-line vitest/expect-expect -- It fails by throwing an Ending.
test("the tutor", async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(",") : [];
  const unknown = only.filter((id) => !CASES.some((one) => one.id === id));
  if (unknown.length > 0) throw new Ending(`There is no case named ${unknown.join(", ")}.`);
  const cases = CASES.filter(({ id }) => only.length === 0 || only.includes(id));
  const run = openRun<Results[string]>(path.join(import.meta.dirname, "runs"), `tutor ${versionOf(filesUsed(), ...only.toSorted(), process.env.TIMES ?? "")}`);
  const kept = cases.filter((one) => isDone(one, run.results[one.id])).length;
  if (kept > 0) console.log(`Carrying on with a run that has ${kept} results.`);

  // The same address as in the app, on a port of its own.
  const secret = randomBytes(32).toString("hex");
  const server = openModelAddress(0, secret);
  await new Promise((resolve) => void server.once("listening", resolve));
  process.env.MODEL_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  process.env.MODEL_SECRET = secret;

  const began = Date.now();
  let requests = 0;
  server.on("request", () => requests++);
  const counted = (ask: Ask): Ask => async (...given) => {
    requests++;
    return await ask(...given);
  };
  const models = { ask: counted(claude(GRADER)), learner: counted(claude(LEARNER)), log: console.log };

  const accepted = fs.existsSync(ACCEPTED) ? read<Results[string]>(ACCEPTED) : undefined;
  const times = Number(process.env.TIMES || 1);
  const problems = await runCases(cases, run, models, times);
  if (problems.length === 0) {
    const changed = cases.filter((one) => hasChanged(one, run.results, accepted?.results));
    problems.push(...(await runCases(changed, run, models, TRIES)));
  }
  server.close();

  const { text, blocked } = report(run.results, accepted?.results, cases);
  console.log(`\nAll the replies are in ${run.file}\n`);
  if (accepted) console.log(`Compared with the accepted run of ${accepted.began.slice(0, 10)}, on ${modelsIn(accepted.results)}.\n`);
  console.log(text);
  console.log(`\nThis took ${requests} requests and ${Math.ceil((Date.now() - began) / 60_000)} minutes, on ${modelsIn(run.results)}.`);
  if (problems.length > 0) throw new Ending(why(problems));
  run.finish();
  if (blocked.length > 0) throw new Ending("This change must not be merged.");
});

/** The exact models that tutored. */
function modelsIn(results: Readonly<Results>) {
  const turns = Object.values(results).flatMap((tries) => tries.flatMap(({ turns }) => turns));
  return [...new Set(turns.map(({ reply }) => reply.model))].join(", ");
}

/** All that the replies and grades depend on. */
function filesUsed() {
  const code = ["convex", "cases"].flatMap((folder) => fs.readdirSync(folder).map((name) => `${folder}/${name}`));
  const used = code.filter((name) => /(?<!\.test)\.ts$/.test(name));
  const pictures = ["photos", "figures"].flatMap((folder) => fs.readdirSync(`cases/${folder}`).map((name) => `cases/${folder}/${name}`));
  return [...used, ...pictures, "server/claude.ts", "sample/judson.json"].toSorted();
}
