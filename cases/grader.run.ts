// Tries a grader on the pairs of replies: npm run cases:grader
// For another one than the usual: GRADER=claude-haiku-5-5 npm run cases:grader
import path from "node:path";
import { test } from "vitest";
import { Ending, why } from "./ending";
import { claude, grade, GRADER } from "./grader";
import type { Grade } from "./grader";
import { doAll } from "./runner";
import { openRun, versionOf } from "./saved";
import { gradings, judgeGrader } from "./trust";

// oxlint-disable-next-line vitest/expect-expect -- It fails by throwing an Ending.
test("the grader", async () => {
  const model = process.env.GRADER || GRADER;
  const all = gradings();
  const version = versionOf(["cases/grader.ts", "cases/pairs.ts", "cases/trust.ts", "server/claude.ts"]);
  const run = openRun<Grade>(path.join(import.meta.dirname, "runs"), `grader ${model} ${version}`);
  const missing = all.filter(({ id }) => !run.results[id]);
  if (missing.length < all.length) console.log(`Carrying on with a run that has ${all.length - missing.length} results.`);

  const ask = claude(model);
  const problems = await doAll(missing, console.log, async ({ id, graded }) => run.save(id, await grade(ask, graded)));

  console.log(`\nGrader: ${model}`);
  if (problems.length > 0) throw new Ending(`Not finished. ${why(problems)}`);
  run.finish();
  const { text, isTrusted } = judgeGrader(run.results);
  console.log(`All the gradings are in ${run.file}\n\n${text}`);
  if (!isTrusted) throw new Ending("It can't be trusted.");
  console.log("It can be trusted.");
});
