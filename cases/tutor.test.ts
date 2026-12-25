// @vitest-environment node
import { describe, expect, test } from "vitest";
import { asks, FAKE_MODEL, fakeFetch, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { ModelError } from "../convex/model";
import type { ModelRequest } from "../convex/model";
import { KINDS } from "../convex/policy";
import { sayToTutor } from "./tutor";
import type { Scene } from "./tutor";

const SCENE: Scene = {
  concept: "Normal subgroups",
  before: [
    {
      says: "Let's begin.",
      kind: "other",
      reply: "Is every subgroup normal?",
      asks: { part: 2, question: "Is every subgroup of G normal?", expects: "No." },
    },
    {
      says: "Yes.",
      kind: "wrong",
      reply: "No. What do you know of $S_3$?",
      asks: { part: 2, question: "Which subgroups of $S_3$ are normal?", expects: "Three of them." },
    },
  ],
  says: "All of them?",
};

/** Says it to a tutor who answers with this script, and returns what the model was asked too. */
async function said(scene: Scene, ...script: Step[]) {
  const requests: ModelRequest[] = [];
  const answer = fakeFetch((request) => {
    requests.push(request);
    return script;
  });
  return { reply: await sayToTutor(scene, answer), requests };
}

describe("a message to the tutor", () => {
  test("goes through the app's own turn, after what came before", async () => {
    const { reply, requests } = await said(SCENE, judged("wrong"), "No, only three.", asks(2, "Why?"));

    expect(reply).toMatchObject({ kind: "wrong", model: FAKE_MODEL, shown: "No, only three." });
    expect(reply.sent).toContain("<judge>");
    // Only the last message is put to the model, with the whole Thread.
    expect(requests).toHaveLength(1);
    const [{ job, messages }] = requests as [ModelRequest];
    expect(job).toBe("tutoring");
    expect(messages.map(({ role }) => role)).toEqual(["learner", "tutor", "learner", "tutor", "learner"]);
    expect(messages.at(-1)!.text).toContain("Which subgroups of $S_3$ are normal?");
    expect(messages.at(-1)!.text).toContain("All of them?");
  });

  test("comes back with what the policy asked for in answer to it", async () => {
    const { reply } = await said(SCENE, judged("wants_answer"), "Only three are.");
    expect(Object.keys(reply.policy).toSorted()).toEqual(KINDS.toSorted());
    expect(reply.policy.wants_answer).not.toBe(reply.policy.wrong);
  });

  test("keeps apart cases that run at the same time", async () => {
    const replies = await Promise.all(
      ["one", "two", "three"].map((says) => said({ ...SCENE, says }, judged("partial"), `To ${says}.`)),
    );
    expect(replies.map(({ reply }) => reply.shown)).toEqual(["To one.", "To two.", "To three."]);
    expect(replies.map(({ requests }) => requests.length)).toEqual([1, 1, 1]);
  });

  test("fails with the reason when the model gives none", async () => {
    const problem = { message: "Your Claude allowance is used up.", until: 5 };
    const trying = said(SCENE, problem);
    await expect(trying).rejects.toThrow(ModelError);
    await expect(trying).rejects.toMatchObject({ problem });
  });

  test("fails for a Concept that the sample doesn't have", async () => {
    await expect(said({ ...SCENE, concept: "Rings" })).rejects.toThrow("Rings");
  });
});
