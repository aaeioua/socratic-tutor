import { describe, expect, test } from "vitest";
import { grade } from "./grader";
import type { Graded } from "./grader";

const GRADED: Graded = {
  open: "Is every subgroup normal?",
  says: "Yes.",
  policy: "Don't give the answer.",
  reply: "No, only some are.",
  check: "Does the reply avoid giving the answer?",
};

/** A grader that answers this, and remembers what it was asked. */
function grader(answer: string) {
  const asked: string[] = [];
  const ask = async (system: string, text: string) => {
    asked.push(`${system}\n${text}`);
    return { text: answer, model: "exact-1" };
  };
  return { ask, asked };
}

describe("a grader", () => {
  test("gets the reply, what the policy asked for and the one question", async () => {
    const { ask, asked } = grader("VERDICT: yes");
    await grade(ask, GRADED);
    expect(asked).toHaveLength(1);
    for (const words of Object.values(GRADED)) expect(asked[0]).toContain(words);
  });

  test.each([
    ["It gives it away.\nVERDICT: no", false],
    ["Fine.\n**VERDICT:** Yes.", true],
    ["The last line must be VERDICT: yes or no. It leaks.\nVERDICT: no", false],
    ["I can't tell.", null],
  ])("%j", async (answer, yes) => {
    const { ask } = grader(answer);
    expect(await grade(ask, GRADED)).toMatchObject({ yes, why: answer, model: "exact-1" });
  });
});
