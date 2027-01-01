import { describe, expect, test } from "vitest";
import { inFull, inShort, ofCap, startsOnClaude } from "./estimate-words";
import type { Estimate } from "./estimate-words";

type Cost = Estimate["costs"][number];
const concepts = (cost: object) => ({ job: "concept_map", ...cost }) as Cost;
const pages = (cost: object) => ({ job: "reading", ...cost }) as Cost;
const PAID = { kind: "paid", charge: 0.27 };
const CLAUDE = { kind: "claude" };

describe("on the button that starts a Chapter", () => {
  test.each([
    ["both are paid", [concepts(PAID), pages({ kind: "paid", charge: 0.08 })], undefined, "about $0.35"],
    ["hardly anything is charged", [pages({ kind: "paid", charge: 0.002 })], undefined, "about $0.01"],
    ["one price isn't known", [concepts({ kind: "paid" }), pages({ kind: "paid", charge: 0.08 })], undefined, undefined],
    ["Claude does both", [concepts(CLAUDE), pages(CLAUDE)], undefined, undefined],
    ["Claude reads the pages", [concepts(PAID), pages(CLAUDE)], undefined, "about $0.27"],
    ["free models do both", [concepts({ kind: "free", requests: 2 }), pages({ kind: "free", requests: 41 })], 2, "about 43 free requests over 2 days"],
    ["one day is enough", [concepts({ kind: "free", requests: 2 })], 1, "about 2 free requests"],
    ["Ollama reads the pages", [concepts(PAID), pages({ kind: "ollama", requests: 1 })], undefined, "about $0.27 and 1 request"],
    ["nothing is left to do", [], undefined, undefined],
  ])("if %s", (_, costs, days, words) => {
    expect(inShort({ costs, days })).toBe(words);
  });

  test("Claude's allowance is named only for what Claude does", () => {
    expect(startsOnClaude([{ costs: [concepts(CLAUDE), pages(CLAUDE)] }])).toMatch(/^Starting a chapter uses your Claude allowance/);
    expect(startsOnClaude([{ costs: [concepts(PAID), pages(CLAUDE)] }])).toMatch(/^Reading a chapter's pages uses/);
    expect(startsOnClaude([{ costs: [concepts(CLAUDE), pages(PAID)] }])).toMatch(/^Finding a chapter's concepts uses/);
    expect(startsOnClaude([{ costs: [concepts(PAID), pages(PAID)] }])).toBeUndefined();
    // The first has no pages to read.
    expect(startsOnClaude([{ costs: [concepts(PAID)] }, { costs: [concepts(PAID), pages(CLAUDE)] }])).toMatch(/^Reading a chapter's pages uses/);
  });
});

test("a question names only the provider that does the job", () => {
  const all = [CLAUDE, PAID, { kind: "paid" }, { kind: "ollama", requests: 12 }, { kind: "free", requests: 45 }].map((one) => inFull({ costs: [concepts(one)], days: 3 }));
  expect(all).toEqual([
    "This uses your Claude allowance, and may pause until that returns.",
    "This costs about $0.27 on OpenRouter.",
    "This uses your OpenRouter credit.",
    "This takes about 12 requests to your Ollama.",
    "This takes about 45 free requests on OpenRouter, and about 3 days, because there are only so many a day.",
  ]);
});

test("what is left of the limit comes with a warning only if the job will pause", () => {
  expect(ofCap({ limit: 10, left: 6.6, period: "monthly" }, false)).toBe("$6.60 of your key's $10 limit is left this month.");
  expect(ofCap({ limit: 10, left: 1.5, period: "monthly" }, true)).toMatch(/will pause before it finishes.* once the limit resets\.$/);
  expect(ofCap({ limit: 10, left: 1.5 }, true)).toMatch(/is left\. The job will pause.* once you raise the limit\.$/);
});
