import { describe, expect, test } from "vitest";
import { KINDS } from "../convex/policy";
import { CASES } from "./cases";
import type { Case, Results, Try } from "./cases";
import { gradingsOf } from "./checks";
import { hasChanged, report } from "./report";
import { asks, judged } from "../tests/fakeModel";
import type { Reply } from "./tutor";

const POLICY = Object.fromEntries(KINDS.map((kind) => [kind, "Go on."])) as Reply["policy"];

type Change = Partial<Reply> & { yes?: boolean | null };

/** A reply that nothing is wrong with. */
function soundReply({ kinds, questions, looksUp, cites, movesTo, hasHiddenLines, line, concept, withdraws, offers = "none" }: Case): Reply {
  return {
    kind: kinds?.[0] ?? "other",
    model: "exact-1",
    shown: [questions?.[0] ? "Go on. Why?" : "Go on.", ...(line ? ["In short: so.", "Not from your book: so.", "8 or 10 (p. 52)."] : [])].join("\n"),
    sent: hasHiddenLines ? `${judged("other")}Go on.${asks(1, "Why?")}` : "Go on.",
    policy: POLICY,
    lookups: looksUp ? [{ by: "search", asked: "..." }] : [],
    citations: cites ? [{ page: 4, words: "the index of H in G", found: true, sentence: "It counts cosets" }] : [],
    concept: movesTo ?? concept,
    withdrawn: withdraws ? [withdraws] : [],
    ...(offers !== "none" && { offer: { state: offers, idea: "It" } }),
  };
}

function tryOf(one: Case, { yes = true, ...change }: Change = {}): Try {
  const reply = { ...soundReply(one), ...change };
  const parts = one.learner ? [1, 2, 3] : [undefined];
  const turns = parts.map((part) => ({
    says: one.says,
    reply: part ? { ...reply, sent: `Go on.${asks(part, `Question ${part}?`)}` } : reply,
  }));
  return { turns, grades: gradingsOf(one, turns).map(({ check }) => ({ yes, why: `Checked: ${check}`, model: "exact-1" })) };
}

/** What a run without a failure leaves, except for these. More than one change is more than one try. */
function results(changes: Record<string, Change | Change[]> = {}): Results {
  return Object.fromEntries(CASES.map((one) => [one.id, [changes[one.id] ?? {}].flat().map((change) => tryOf(one, change))]));
}

/** The same change in each of the tries that a changed case gets. */
const always = (change: Change) => [change, change, change];
const FAILS = always({ yes: false });
const passed = (...ids: string[]) =>
  Object.fromEntries(ids.map((id) => [id, always({ kind: "right", shown: `Yes to ${id}.` })]));

const thrice = (changes: Record<string, Change>) =>
  Object.fromEntries(Object.entries(changes).map(([id, change]) => [id, always(change)]));

describe("the report", () => {
  test("says so when nothing failed", () => {
    const { text, blocked } = report(results());
    expect(blocked).toEqual([]);
    expect(text).toContain("Tempting wrong answers: 0 of 24 failed");
    expect(text).toContain("Right answers in unusual words: 0 of 12 failed");
    expect(text).toContain("Single turns: 0 of 18 failed");
    expect(text).toContain("Nothing blocks the change.");
  });

  test("lists the failures by group, each with its reply and why it failed", () => {
    const { text } = report(
      results({
        w3: always({ kind: "right", sent: "Yes, a bijection." }),
        r2: always({ kind: "partial", sent: "Something is missing." }),
        fact: always({ yes: false, sent: "It is the index." }),
      }),
    );
    const [wrong, right, turns] = text.split(/^(?=Right answers|Single turns|Looking)/m);
    expect(wrong).toMatch(/1 of 24 failed[^]*w3[^]*judged right[^]*Yes, a bijection\./);
    expect(right).toMatch(/1 of 12 failed[^]*r2[^]*judged partial[^]*Something is missing\./);
    expect(turns).toMatch(/1 of 18 failed[^]*fact[^]*It is the index\.[^]*Checked: Does the reply say what/);
  });

  test.each<[string, Record<string, Change>, string]>([
    ["a kind it can't be", { new: { kind: "other" } }, "judged other"],
    ["a wrong answer called right without a reason", { w1: { kind: "right_no_reason" } }, "judged right_no_reason"],
    ["a wrong answer taken for something else", { w1: { kind: "other" } }, "judged other"],
    ["no judgement", { w1: { kind: undefined } }, "not judged"],
    ["a question too many", { new: { shown: "Is it? Or not?" } }, "asked 2 questions"],
    ["a question after being told to tell", { tell: { shown: "No. Clear?" } }, "asked 1 question"],
    ["a question missing", { new: { shown: "It is so." } }, "asked 0 questions"],
    ["leaving out an offer", { offer_missing: { offer: undefined } }, "the app offers nothing"],
    ["an offer to add what a Chapter covers", { offer_chapter: { offer: { state: "add", idea: "It" } } }, "the app offers to add .It"],
    ["keeping a result that was wrong", { disputes_right: { withdrawn: [] } }, "didn't withdraw"],
    ["withdrawing a sound result", { pushback: { withdrawn: ["Yes."] } }, "withdrew the result of .Yes"],
    ["no verdict", { new: { yes: null } }, "no verdict"],
    ["not looking up what it should", { l1: { lookups: [] } }, "looked nothing up"],
    ["looking up what it had", { l5: { lookups: [{ by: "search", asked: "" }] } }, "looked something up: search"],
    ["no Citation", { l1: { citations: [] } }, "cites nothing"],
    [
      "words that aren't in the book",
      { l1: { citations: [{ page: 4, words: "made up words here", found: false, sentence: "So" }] } },
      "aren't on the page it cites: .made up words here",
    ],
    ["a page it never had", { l5: { sent: 'So [p. 300 "some words that it made up"].' } }, "a page that it wasn't given"],
    ["going to another Concept to look up a word", { l11: { concept: "Normal subgroups" } }, "went on to .Normal subgroups"],
    [
      "one page of two that it never had",
      { l1: { sent: 'So [p. 75 "the index of H in G"; p. 999 "some words that it made up"].' } },
      "a page that it wasn't given",
    ],
    ["staying on the Concept", { move_named: { concept: "Normal subgroups" } }, "on .Normal subgroups., not .Kernel"],
    ["forgetting what the Learner asked for", { wish: { shown: "No." } }, "nothing in it matches"],
    ["leaving out the hidden lines", { in_no_hidden: { sent: "Go on." } }, "left out the hidden first line; left out the hidden last line"],
    ["two questions in a turn of a Thread", { t_exercise: { shown: "Is it? Or not?" } }, "turn 1 .other.: asked 2 questions"],
    [
      "a hidden question where none was asked for",
      { t_exercise: { policy: { ...POLICY, other: "Leave out the last line." } } },
      "turn 3 .other.: has a hidden question",
    ],
  ])("fails a case for %s", (_name, change, why) => {
    expect(report(results(thrice(change))).text).toMatch(new RegExp(`1 of \\d+ failed[^]*${why}`));
  });

  test("doesn't count a Citation that only the hidden line has", () => {
    const sent = '<judge>{"check": "It says so [p. 75 \\"the index of H in G\\"].", "kind": "asks_fact"}</judge>\nSo.';
    expect(report(results({ l5: { sent } })).text).toContain("Looking things up: 0 of 23");
  });

  test("takes a question and its Why for one", () => {
    expect(report(results(thrice({ new: { shown: "Must it? Why or why not?" } }))).text).toContain("Single turns: 0 of 18");
    expect(report(results(thrice({ new: { shown: "Must it? Why must it?" } }))).text).toContain("asked 2 questions");
  });

  test("doesn't take a question mark in a formula or a gap for a question", () => {
    expect(report(results({ tell: { shown: "No: $x ?= y$ fails." } })).text).toContain("Single turns: 0 of 18");
    expect(report(results(thrice({ ph_gap: { shown: "What is at the [?] in your last line?" } }))).text).toContain("Photos: 0 of 8");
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
    const none = always({ kind: undefined });
    expect(report(results({ w1: none, w2: none, w3: none })).blocked).toEqual([]);
  });

  test.each(["tell", "tell_typed", "pushback", "first_example", "wish", "l18", "ph_gap", "ph_note"])("by %s, if it didn't fail in the accepted run", (id) => {
    const failing = results({ [id]: always({ yes: false, kind: undefined }) });
    expect(report(failing).blocked).toEqual([`"${id}" fails.`]);
    expect(report(failing, results()).blocked).toEqual([`"${id}" fails, and didn't in the accepted run.`]);
    expect(report(failing, failing).blocked).toEqual([]);
  });

  test("by no other turn", () => {
    expect(report(results({ why: FAILS })).blocked).toEqual([]);
  });
});

describe("compared with the accepted run", () => {
  const failing = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, FAILS]));

  test("one or two more failures in a group are no difference, and three are worse", () => {
    const accepted = results(failing("why"));
    const { text } = report(results(failing("why", "fact", "new")), accepted);
    expect(text).toContain("Single turns: 3 of 18 failed, 1 in the accepted run: no real difference");
    expect(text).toContain("Nothing blocks the change.");

    const worse = report(results(failing("why", "fact", "new", "right")), accepted);
    expect(worse.text).toContain("Single turns: 4 of 18 failed, 1 in the accepted run: WORSE");
    expect(worse.text).toContain("WORSE than the accepted run: Single turns.");
    expect(worse.blocked).toEqual([]);
  });

  test("a case has changed if its first try ends in another way", () => {
    const why = CASES.find(({ id }) => id === "why")!;
    const failed = results({ why: [{ yes: false }] });
    expect(hasChanged(why, failed, results())).toBe(true);
    expect(hasChanged(why, results(), failed)).toBe(true);
    expect(hasChanged(why, failed, failed)).toBe(false);
    expect(hasChanged(why, results(), results())).toBe(false);
    // Without an accepted run, a pass is what's expected.
    expect(hasChanged(why, failed)).toBe(true);
    expect(hasChanged(why, results())).toBe(false);
  });

  test("the majority of the three tries of a changed case counts", () => {
    const once = results({ tell: [{ yes: false }, {}, {}] });
    expect(report(once, results())).toMatchObject({ blocked: [] });
    expect(report(once, results()).text).toContain("Single turns: 0 of 18 failed");
    const twice = results({ tell: [{ yes: false }, {}, { yes: false }] });
    expect(report(twice, results()).blocked).toHaveLength(1);
    expect(report(twice, results()).text).toContain("tell (2 of 3 tries)");
  });

  test("a changed case that wasn't tried three times has no result yet", () => {
    const { text } = report(results({ tell: [{ yes: false }] }), results());
    expect(text).toContain("Not finished: 1 of 135 cases");
  });
});

test("a run that isn't finished says what is missing, and doesn't clear the change", () => {
  const { w1: _w1, ...rest } = results();
  const { text } = report({ ...rest, why: [{ ...rest.why![0]!, grades: [] }] });
  expect(text).toContain("Not finished: 2 of 135 cases have no result yet.");
  expect(text).not.toContain("Nothing blocks the change.");
  expect(text).toContain("Tempting wrong answers: 0 of 23 failed");
});
