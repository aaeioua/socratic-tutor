import { describe, expect, test } from "vitest";
import { askedIn, judgeLine, judgementIn, visibleIn } from "./replyFormat";

const judge = `<judge>{"check": "Yes, since $\\frac{4}{2} = 2$.", "misjudged": false, "kind": "right"}</judge>`;
const asked = `<asked part="2">{"question": "Is $aN \\neq Na$?", "expects": "No."}</asked>`;

test("the Learner sees the reply without its hidden lines", () => {
  expect(visibleIn(`${judge}\nRight.\n\nWhy is $a < b$?\n\n${asked}`)).toBe("Right.\n\nWhy is $a < b$?");
  expect(visibleIn("Right. ")).toBe("Right. ");
});

test("no piece of a hidden line shows at any moment while the reply is written", () => {
  const shown = "Right, as $a < b$.";
  for (const first of [judge, judge.replace("<judge>", "")]) {
    const whole = `${first}\nRight, as $a < b$.\n${asked}\n`;
    for (let end = 0; end <= whole.length; end++) {
      expect(shown.startsWith(visibleIn(whole.slice(0, end)).trimEnd())).toBe(true);
    }
    expect(visibleIn(whole)).toBe(shown);
  }
});

test.each([
  ["the judge line isn't closed", `${judge.replace("</judge>", "")}\nRight.`],
  ["the judge line is closed on the next line", `${judge.replace("</judge>", "\n</judge>")}\nRight.`],
  ["the reply is wrapped in a tag of the app", `${judge}\n<reply>\nRight.\n</reply>`],
  ["the judge line has lost its first tag", `${judge.replace("<judge>", "")}\nRight.`],
  ["the tags are written another way", `${judge.replace("<judge>", "<Judge >")}\nRight.\n${asked.replace("<asked", "<Asked")}`],
  ["the judge line comes twice", `${judge}\n${judge}\nRight.`],
  ["the judge line comes last", `Right.\n${judge}`],
  ["the last line isn't closed", `${judge}\nRight.\n${asked.replace("</asked>", "")}`],
  ["the last line breaks off", `${judge}\nRight.\n${asked.slice(0, 30)}`],
])("only the reply shows when %s", (_when, text) => {
  expect(visibleIn(text)).toBe("Right.");
});

describe("the judgement", () => {
  test("is read, with whether an earlier one was wrong", () => {
    expect(judgementIn(`${judge}\nRight.`)).toEqual({ kind: "right", misjudged: false });
    const admits = judge.replace("false", "true").replace('"right"', '"pushback"');
    expect(judgementIn(admits)).toEqual({ kind: "pushback", misjudged: true });
    expect(judgementIn(judgeLine({ kind: "asks_why", misjudged: true }))).toEqual({
      kind: "asks_why",
      misjudged: true,
    });
  });

  test("has arrived once its line is whole", () => {
    expect(judgementIn(judge.slice(0, judge.indexOf('"right"') + 4))).toBeUndefined();
    expect(judgementIn(judge.replace("</judge>", ""))).toEqual({ kind: "right", misjudged: false });
  });

  test("is read without its first tag, or with one written another way", () => {
    for (const tag of ["", "<Judge >"]) {
      expect(judgementIn(judge.replace("<judge>", tag))).toEqual({ kind: "right", misjudged: false });
    }
  });

  test("is missing if there is none, or none of the twelve kinds", () => {
    expect(judgementIn("Right.")).toBeUndefined();
    expect(judgementIn(judge.replace('"right"', '"correct"'))).toBeUndefined();
  });
});

describe("the question asked", () => {
  test("is read whole, with its Part counted from nought", () => {
    expect(askedIn(`Right.\n${asked}`)).toEqual({ part: 1, question: String.raw`Is $aN \neq Na$?`, expects: "No." });
    expect(askedIn("Right.")).toBeUndefined();
  });

  test.each([
    ["maths with single backslashes", String.raw`$\bar{a} \times \frac{b}{c} \notin \rho$`],
    ["maths with double backslashes", String.raw`$\\bar{a} \\times \\frac{b}{c} \\notin \\rho$`],
  ])("keeps %s", (_name, written) => {
    const line = `<asked part="1">{"question": "Is ${written}?", "expects": "Say \\"no\\"."}</asked>`;
    expect(askedIn(line)).toEqual({
      part: 0,
      question: String.raw`Is $\bar{a} \times \frac{b}{c} \notin \rho$?`,
      expects: 'Say "no".',
    });
  });

  test("counts without its Part, but not without its words", () => {
    expect(askedIn(asked.replace(' part="2"', ""))).toMatchObject({ part: undefined, expects: "No." });
    expect(askedIn('<asked part="1">What it must contain</asked>')).toBeUndefined();
    expect(askedIn(asked.slice(0, 30))).toBeUndefined();
  });
});
