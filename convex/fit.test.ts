import { expect, test } from "vitest";
import { fit, forwardBackward, MAX_VALUES, MIN_VALUES } from "./fit";
import type { Fitted, Outcome } from "./fit";
import { STARTING } from "./mastery";

/** Answers in letters: P for a pass and M for a miss by one judge, and in small letters by another. */
const answers = (letters: string): Outcome[] =>
  letters.split("").map((letter) => ({ passed: letter.toUpperCase() === "P", model: letter === letter.toUpperCase() ? "one" : "two" }));

const AT_START: Fitted = { prior: 0.2, learn: 0.1, judges: [] };
const TWO_JUDGES: Fitted = {
  prior: 0.35,
  learn: 0.15,
  judges: [{ model: "one", guess: 0.25, slip: 0.05 }, { model: "two", guess: 0.4, slip: 0.2 }],
};

/** The same by adding up every way in which the Concept can have been known or not at each answer. */
function byEverySequence(outcomes: Outcome[], { prior, learn, judges }: Fitted) {
  const known = outcomes.map(() => 0);
  const learned = outcomes.slice(1).map(() => 0);
  let all = 0;
  for (let bits = 0; bits < 2 ** outcomes.length; bits++) {
    const states = outcomes.map((_, i) => (bits >> i) % 2 === 1);
    let chance = 1;
    for (const [i, { passed, model }] of outcomes.entries()) {
      const { guess, slip } = judges.find((judge) => judge.model === model)!;
      const toKnown = i === 0 ? prior : states[i - 1] ? 1 : learn;
      chance *= states[i] ? toKnown : 1 - toKnown;
      const toPass = states[i] ? 1 - slip : guess;
      chance *= passed ? toPass : 1 - toPass;
    }
    all += chance;
    for (const [i, isKnown] of states.entries()) {
      if (isKnown) known[i]! += chance;
      if (i > 0 && isKnown && !states[i - 1]) learned[i - 1]! += chance;
    }
  }
  return { known: known.map((one) => one / all), learned: learned.map((one) => one / all), logLikelihood: Math.log(all) };
}

test.each(["P", "m", "PMp", "mmPPp", "PpMmPM", "MMMMpppp"])("%s gives the same as adding up every hidden sequence, with two judges", (letters) => {
  const { known, learned, logLikelihood } = forwardBackward(answers(letters), TWO_JUDGES);
  const expected = byEverySequence(answers(letters), TWO_JUDGES);
  for (const [i, chance] of expected.known.entries()) expect(known[i]).toBeCloseTo(chance, 12);
  for (const [i, chance] of expected.learned.entries()) expect(learned[i]).toBeCloseTo(chance, 12);
  expect([known.length, learned.length]).toEqual([letters.length, letters.length - 1]);
  expect(logLikelihood).toBeCloseTo(expected.logLikelihood, 12);
});

test("pass, miss, pass, pass at the starting values gives what the spec says", () => {
  const { known, logLikelihood } = forwardBackward(answers("PMPP"), AT_START);
  expect(known.map((one) => one.toFixed(4))).toEqual(["0.4733", "0.5154", "0.8183", "0.8788"]);
  expect(logLikelihood).toBeCloseTo(-3.48, 4);
});

test("no results give back the starting values", () => {
  expect(fit([])).toEqual(AT_START);
  expect(fit([[]])).toEqual(AT_START);
});

// It computes for seconds, and longer while the other tests run.
test("no value passes its limits, however one-sided the answers", { timeout: 20_000 }, () => {
  const many = (letters: string) => Array.from({ length: 5000 }, () => answers(letters));
  const fits = ["P", "M", "PPPPPPPP", "MMMMMMMM", "MP", "PM", "PMPMPMPM", "MMMMPPPP"].map((letters) => fit(many(letters)));
  const valuesOf = ({ prior, learn, judges }: Fitted) => judges.map(({ guess, slip }) => ({ prior, learn, guess, slip }));
  const all = fits.flatMap(valuesOf);
  for (const name of ["prior", "learn", "guess", "slip"] as const) {
    const found = all.map((values) => values[name]);
    expect(Math.min(...found)).toBeGreaterThanOrEqual(MIN_VALUES[name]);
    expect(Math.max(...found)).toBeLessThanOrEqual(MAX_VALUES[name]);
    // They were put to the test.
    expect(found.some((value) => value === MIN_VALUES[name] || value === MAX_VALUES[name])).toBe(true);
  }
  expect(MIN_VALUES).toEqual({ prior: 0.01, learn: 0.01, guess: 0.01, slip: 0.01 });
  expect(MAX_VALUES).toEqual({ prior: 0.9, learn: 0.5, guess: 0.4, slip: 0.3 });
});

test("made-up answers by two judges give what fit.py on prototype/mastery-rules makes of them", () => {
  const { prior, learn, judges } = fit(
    `PMPMPPMPP MMPPP MMMMPPP PPP PPP PPP PPMPP PPP MPMPMMMMPP MMPMPMPPP MPmpmppp PPp MMppp PPp
     ppP mpMPPP mmMMPMMMMP ppP ppp mmppp mmppp mppmmppp ppmpp ppmpp mmmpmmmppm ppp ppp mpmmmppp`.split(/\s+/).map(answers),
  );
  expect(prior).toBeCloseTo(0.2847287406877807, 10);
  expect(learn).toBeCloseTo(0.1629332939638109, 10);
  expect(judges.map(({ model }) => model)).toEqual(["one", "two"]);
  for (const [i, [guess, slip]] of [[0.240390775308, 0.104073768978], [0.247593446352, 0.100288764957]].entries()) {
    expect(judges[i]!.guess).toBeCloseTo(guess!, 10);
    expect(judges[i]!.slip).toBeCloseTo(slip!, 10);
  }
});

test("a judge without answers of its own begins at the starting values", () => {
  const { known } = forwardBackward(answers("p"), { ...TWO_JUDGES, judges: TWO_JUDGES.judges.slice(0, 1) });
  const { guess, slip } = STARTING;
  expect(known[0]).toBeCloseTo((0.35 * (1 - slip)) / (0.35 * (1 - slip) + 0.65 * guess), 12);
});
