// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ModelError } from "../convex/model";
import { fakeFetch, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { CASES } from "./cases";
import type { Results } from "./cases";
import { runCases } from "./runner";
import { openRun } from "./saved";

const LIMIT = { message: "Your Claude allowance is used up.", until: Date.UTC(2026, 0, 1, 12) };
// Two that only code judges, and two for the grader as well.
const SOME = CASES.filter(({ id }) => ["w1", "r1", "tell", "why"].includes(id));

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "cases-"));
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

/** Runs the cases with a tutor who has this many answers left, and a grader likewise. */
async function run({ replies = 100, grades = 100, tutor = "v1", cases = SOME } = {}) {
  const asked = { tutor: 0, grader: 0 };
  const answer = fakeFetch((): Step[] => {
    if (asked.tutor === replies) return [LIMIT];
    asked.tutor++;
    return [judged("other"), "Go on."];
  });
  const ask = async () => {
    if (asked.grader === grades) throw new ModelError(LIMIT);
    asked.grader++;
    return { text: "VERDICT: yes", model: "exact-1" };
  };
  const saved = openRun<Results[string]>(folder, tutor);
  const problems = await runCases(cases, saved, { answer, ask, log: () => undefined });
  return { asked, problems, results: openRun<Results[string]>(folder, tutor).results };
}

describe("a run", () => {
  test("asks the tutor once a case, and the grader only about the turns", async () => {
    const { asked, problems, results } = await run();
    expect(asked).toEqual({ tutor: 4, grader: 2 });
    expect(problems).toEqual([]);
    expect(Object.keys(results).toSorted()).toEqual(["r1", "tell", "w1", "why"]);
    expect(results.why).toMatchObject({ reply: { kind: "other", shown: "Go on." }, grade: { yes: true } });
    expect(results.w1!.grade).toBeUndefined();
  });

  test("that hits the limit keeps what it has, and carries on from there", async () => {
    const first = await run({ replies: 3 });
    expect(Object.keys(first.results)).toHaveLength(3);
    expect(first.problems[0]).toMatchObject(LIMIT);

    const second = await run();
    expect(second.asked.tutor).toBe(1);
    expect(first.asked.grader + second.asked.grader).toBe(2);
    expect(Object.keys(second.results)).toHaveLength(4);
  });

  test("whose grader hits the limit doesn't ask the tutor again", async () => {
    await run({ grades: 0 });
    expect((await run()).asked).toEqual({ tutor: 0, grader: 2 });
  });

  test("stops asking once the limit is reached", async () => {
    let asked = 0;
    const answer = fakeFetch(() => {
      asked++;
      return [LIMIT];
    });
    const ask = async () => ({ text: "", model: "" });
    await runCases(CASES, openRun<Results[string]>(folder, "v1"), { answer, ask, log: () => undefined });
    expect(asked).toBeLessThan(CASES.length / 2);
  });

  test("stops at once without a sign-in, and says how to sign in here", async () => {
    const signedOut = { message: "In the app's folder, run:", command: "podman compose exec app claude-login" };
    const ask = async () => ({ text: "", model: "" });
    const run = openRun<Results[string]>(folder, "v1");
    const problems = await runCases(CASES, run, { answer: fakeFetch(() => [signedOut]), ask, log: () => undefined });
    expect(problems.length).toBeLessThan(CASES.length / 2);
    expect(problems[0]!.message).toBe("Claude isn't signed in on this computer. Run `claude auth login`.");
  });

  test("starts over when the tutor has changed, or the last run was finished", async () => {
    await run({ replies: 3 });
    expect((await run({ tutor: "v2" })).asked.tutor).toBe(4);

    const done = openRun(folder, "v2");
    done.finish();
    expect(openRun(folder, "v2").results).toEqual({});
  });
});
