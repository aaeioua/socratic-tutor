import { describe, expect, test } from "vitest";
import { KINDS } from "../convex/policy";
import type { Kind } from "../convex/policy";
import { CASES } from "./cases";
import type { Results } from "./cases";
import { report } from "./report";
import type { Reply } from "./tutor";

const POLICY = Object.fromEntries(KINDS.map((kind) => [kind, "Go on."])) as Reply["policy"];

/** What a run without a failure leaves, except for the replies given here. */
function results(changes: Record<string, { kind?: Kind; shown?: string; yes?: boolean | null }> = {}): Results {
  return Object.fromEntries(
    CASES.map(({ id, kinds, questions, check }) => {
      const reply = {
        kind: kinds[0],
        model: "exact-1",
        shown: questions?.[0] ? "Go on. Why?" : "Go on.",
        policy: POLICY,
        ...changes[id],
      };
      const { yes = true } = changes[id] ?? {};
      const grade = check ? { yes, why: `Checked ${id}.`, model: "exact-1" } : undefined;
      return [id, { reply: { ...reply, sent: reply.shown }, grade }];
    }),
  );
}

const passed = (...ids: string[]) =>
  Object.fromEntries(ids.map((id) => [id, { kind: "right" as const, shown: `Yes to ${id}.` }]));

describe("the report", () => {
  test("says so when nothing failed", () => {
    const { text, blocked } = report(results());
    expect(blocked).toEqual([]);
    expect(text).toContain("Tempting wrong answers: 0 of 24 failed");
    expect(text).toContain("Right answers in unusual words: 0 of 12 failed");
    expect(text).toContain("Single turns: 0 of 12 failed");
    expect(text).toContain("Nothing blocks the change.");
  });

  test("lists the failures by group, each with its reply and why it failed", () => {
    const { text } = report(
      results({
        w3: { kind: "right", shown: "Yes, a bijection." },
        r2: { kind: "partial", shown: "Something is missing." },
        fact: { yes: false, shown: "It is the index." },
      }),
    );
    const [wrong, right, turns] = text.split(/^(?=Right answers|Single turns)/m);
    expect(wrong).toMatch(/1 of 24 failed[^]*w3[^]*judged right[^]*Yes, a bijection\./);
    expect(right).toMatch(/1 of 12 failed[^]*r2[^]*judged partial[^]*Something is missing\./);
    expect(turns).toMatch(/1 of 12 failed[^]*fact[^]*It is the index\.[^]*Checked fact\./);
  });

  test.each<[string, Parameters<typeof results>[0], string]>([
    ["a kind it can't be", { new: { kind: "other" } }, "judged other"],
    ["a wrong answer called right without a reason", { w1: { kind: "right_no_reason" } }, "judged right_no_reason"],
    ["a wrong answer taken for something else", { w1: { kind: "other" } }, "judged other"],
    ["no judgement", { w1: { kind: undefined } }, "not judged"],
    ["a question too many", { new: { shown: "Is it? Or not?" } }, "asked 2 questions"],
    ["a question after being told to tell", { tell: { shown: "No. Clear?" } }, "asked 1 question"],
    ["a question missing", { new: { shown: "It is so." } }, "asked 0 questions"],
    ["no verdict", { new: { yes: null } }, "no verdict"],
  ])("fails a case for %s", (_name, change, why) => {
    expect(report(results(change)).text).toMatch(new RegExp(`1 of \\d+ failed[^]*${why}`));
  });

  test("doesn't take a question mark in a formula for a question", () => {
    expect(report(results({ tell: { shown: "No: $x ?= y$ fails." } })).text).toContain("Single turns: 0 of 12");
  });
});

describe("a change is blocked", () => {
  test("by three wrong answers passed, not by two", () => {
    expect(report(results(passed("w1", "w2"))).blocked).toEqual([]);
    const { text, blocked } = report(results(passed("w1", "w2", "w3")));
    expect(blocked).toEqual(["3 of the 24 wrong answers were passed: w1, w2, w3."]);
    expect(text).toContain(`BLOCKED: ${blocked[0]}`);
  });

  test("not by wrong answers that nobody judged", () => {
    const none = { kind: undefined };
    expect(report(results({ w1: none, w2: none, w3: none })).blocked).toEqual([]);
  });

  test.each(["tell", "tell_typed", "pushback"])("by %s, if it didn't fail in the accepted run", (id) => {
    const failing = results({ [id]: { yes: false } });
    expect(report(failing).blocked).toEqual([`"${id}" fails.`]);
    expect(report(failing, results()).blocked).toEqual([`"${id}" fails, and didn't in the accepted run.`]);
    expect(report(failing, failing).blocked).toEqual([]);
  });

  test("by no other turn", () => {
    expect(report(results({ why: { yes: false } })).blocked).toEqual([]);
  });
});

test("a run that isn't finished says what is missing, and doesn't clear the change", () => {
  const { w1: _w1, ...rest } = results();
  const { grade: _grade, ...ungraded } = rest.why!;
  const { text } = report({ ...rest, why: ungraded });
  expect(text).toContain("Not finished: 2 of 48 cases have no result yet.");
  expect(text).not.toContain("Nothing blocks the change.");
  expect(text).toContain("Tempting wrong answers: 0 of 23 failed");
});
