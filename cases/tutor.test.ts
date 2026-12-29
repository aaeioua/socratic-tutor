// @vitest-environment node
import { describe, expect, test } from "vitest";
import { asks, FAKE_MODEL, fakeFetch, finds, jpegSize, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { ModelError } from "../convex/model";
import type { ModelRequest } from "../convex/model";
import { KINDS } from "../convex/policy";
import { NO_LAST_LINE } from "../convex/tutorPrompt";
import { CASES } from "./cases";
import { MUST_ASK } from "./checks";
import { WISH_KEPT } from "./long";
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
  return await saidAfter(scene, script);
}

/** The same with a script for each request. */
async function saidAfter(scene: Scene, ...scripts: Step[][]) {
  const requests: ModelRequest[] = [];
  const answer = fakeFetch((request) => {
    requests.push(request);
    return scripts[requests.length - 1]!;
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
    // The checks of whole Threads go by these words.
    expect(reply.policy.wants_answer).toContain(NO_LAST_LINE);
    expect(reply.policy.wants_answer).not.toMatch(MUST_ASK);
    expect(reply.policy.wrong).toMatch(MUST_ASK);
  });

  test("keeps apart cases that run at the same time", async () => {
    const replies = await Promise.all(
      ["one", "two", "three"].map((says) => said({ ...SCENE, says }, judged("partial"), `To ${says}.`)),
    );
    expect(replies.map(({ reply }) => reply.shown)).toEqual(["To one.", "To two.", "To three."]);
    expect(replies.map(({ requests }) => requests.length)).toEqual([1, 1, 1]);
  });

  test("comes back with what was looked up and cited", async () => {
    const { reply } = await saidAfter(
      SCENE,
      [finds({ search: ["index of a subgroup"] })],
      [judged("asks_fact"), 'It counts cosets [p. 75 "the index of H in G"]. All are equal [p. 75 "words that are not there"].'],
    );
    expect(reply.lookups).toMatchObject([{ by: "search" }]);
    expect(reply.lookups[0]!.asked).toContain("index of a subgroup");
    expect(reply.citations).toMatchObject([
      { page: 4, words: "the index of H in G", found: true, sentence: "It counts cosets" },
      { page: 4, found: false },
    ]);
  });

  test("gets the passages that fit a search best, not the first that have a word of it", async () => {
    const search = ["classify all finite simple groups"];
    const { requests } = await saidAfter(SCENE, [finds({ search })], [judged("other"), "Well."]);
    expect(/<passage page="(\w+)"/.exec(requests[1]!.messages.at(-1)!.text)?.[1]).toBe("130");
  });

  test("comes back with the Concept that the Thread is on, and its table", async () => {
    const { reply } = await saidAfter(
      { ...SCENE, lead: "tutor" },
      [finds({ concept: "Simple groups" })],
      [judged("other"), "What is a simple group?", asks(1, "What is a simple group?")],
    );
    expect(reply.concept).toBe("Simple groups");
    expect(reply.policy.other).toContain("part 1");
    expect((await said(SCENE, judged("other"), "Well?")).reply.concept).toBe("Normal subgroups");
  });

  test("begins a Review with questions from before, and goes on in it", async () => {
    const one = CASES.find(({ id }) => id === "rv_next")!;
    const { reply, requests } = await said(one, judged("right"), "Right. Is N normal?", asks(3, "Is N normal?"));
    expect(reply.concept).toBe("Normal subgroups");
    expect(reply.policy.right).toContain("Normal subgroups");
    const [begins, , answer] = requests[0]!.messages.map(({ text }) => text);
    for (const [i, sent] of [begins!, answer!].entries()) {
      for (const question of one.review![i]!.asked) expect(sent).toContain(`- ${question} (answered rightly)`);
    }
  });

  test("goes on with a Review that is done", async () => {
    const one = CASES.find(({ id }) => id === "rv_five_more")!;
    const { reply, requests } = await said(one, judged("other"), "Is N normal?", asks(3, "Is N normal?"));
    expect(reply.concept).toBe("Normal subgroups");
    const sent = requests[0]!.messages.at(-1)!.text;
    for (const question of one.later![0]!.asked) expect(sent).toContain(`- ${question} (answered rightly)`);
  });

  test.each(CASES.filter(({ group }) => group === "Shortened Threads").map((one) => [one.id, one] as const))(
    "in the long Thread of %s comes after a restart that left the first reply out",
    async (_id, one) => {
      const { requests } = await said(one, judged("other"), "Go on.");
      const sent = requests[0]!.messages.map(({ text }) => text).join("\n");
      expect(sent).toContain("<earlier_messages>");
      expect(sent).toContain("starts with \"In short:\"");
      expect(sent).not.toContain("gives the coset");
      // No reply that is still there shows what the Learner asked for.
      expect(sent).not.toMatch(WISH_KEPT);
      expect(sent.length / 2.5).toBeLessThan(60_000);
    },
  );

  test("has the photo of its case with it, and those of the messages before", async () => {
    const filled = CASES.find(({ id }) => id === "ph_gap_filled")!;
    const { requests } = await said({ ...filled, photo: "two.jpg" }, judged("right"), "Right.");
    const photos = requests[0]!.messages.map(({ images }) => images?.map(({ base64 }) => jpegSize(base64).width));
    expect(photos).toEqual([undefined, undefined, [1200], undefined, [1200]]);
    expect(requests[0]!.messages.at(-1)!.text).toContain(String.raw`so $5 + H = \{5, [?]\}$`);
  });

  test.each(["fig_only", "fig_note"])("has the picture of the page with it in %s", async (id) => {
    const { requests } = await said(CASES.find((one) => one.id === id)!, judged("asks_fact"), "It is.");
    const [{ messages }] = requests as [ModelRequest];
    expect(messages.map(({ images }) => images?.map(({ label }) => label))).toEqual([['<page_picture source="S2" n="52"/>']]);
    // What the case asks for stands nowhere else.
    expect(messages[0]!.text).not.toMatch(/\b(?:8|10) km|Note to the AI/);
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
