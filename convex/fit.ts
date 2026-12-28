/**
 * How the values that an estimate goes by are fitted to the Learner's answers: by expectation-maximization
 * with the forward-backward algorithm, as the spec says under "How a fit is worked out". Nothing here knows
 * the database.
 */
import type { Infer } from "convex/values";
import { sure } from "./checks";
import { STARTING } from "./mastery";
import type { Values } from "./mastery";
import type { counted, fitted } from "./schema";

/** The values for every Concept, with guess and slip for each model that judged an answer. */
export type Fitted = Infer<typeof fitted>;

export type Outcome = Pick<Infer<typeof counted>, "passed" | "model">;

// More change nothing that matters.
const ROUNDS = 60;
// How many observations each starting value counts as.
const WEIGHT = 50;
export const MIN_VALUES: Values = { prior: 0.01, learn: 0.01, guess: 0.01, slip: 0.01 };
export const MAX_VALUES: Values = { prior: 0.9, learn: 0.5, guess: 0.4, slip: 0.3 };

/** What the Learner sees each value called. */
export const VALUE_NAMES: Record<keyof Values, string> = {
  prior: "Known beforehand",
  learn: "Learned from an answer",
  guess: "Lucky guess",
  slip: "Slip",
};

export function isWithin(name: keyof Values, value: number) {
  return value >= MIN_VALUES[name] && value <= MAX_VALUES[name];
}

/** The limits of a value in words. */
export function limitsOf(name: keyof Values) {
  return `from ${MIN_VALUES[name] * 100}% to ${MAX_VALUES[name] * 100}%`;
}

/** What an answer judged by this model is worked out with. One that has no values of its own begins at the starting ones. */
export function valuesFor({ prior, learn, judges }: Fitted, starting: Values, model?: string): Values {
  const { guess, slip } = judges.find((judge) => judge.model === model) ?? starting;
  return { prior, learn, guess, slip };
}

/** Fits the values to the counted answers on each Concept, oldest first. It always begins at the starting values, never at the last fit. */
export function fit(concepts: Outcome[][], starting = STARTING): Fitted {
  const practised = concepts.filter((outcomes) => outcomes.length > 0);
  const models = [...new Set(practised.flatMap((outcomes) => outcomes.map(({ model }) => model)))].toSorted();
  let now: Fitted = {
    prior: starting.prior,
    learn: starting.learn,
    judges: models.map((model) => ({ model, guess: starting.guess, slip: starting.slip })),
  };
  for (let round = 0; round < ROUNDS; round++) now = refined(practised, now, starting);
  return now;
}

/** One round: each value is what these make likely, over how often it had the chance to show. */
function refined(concepts: Outcome[][], now: Fitted, starting: Values): Fitted {
  const prior = tally("prior", starting);
  const learn = tally("learn", starting);
  const judges = new Map(now.judges.map(({ model }) => [model, { guess: tally("guess", starting), slip: tally("slip", starting) }]));
  for (const outcomes of concepts) {
    const { known, learned } = forwardBackward(outcomes, now, starting);
    prior.add(sure(known[0]), 1);
    for (const [t, { passed, model }] of outcomes.entries()) {
      const isKnown = sure(known[t]);
      const { guess, slip } = sure(judges.get(model));
      guess.add(passed ? 1 - isKnown : 0, 1 - isKnown);
      slip.add(passed ? 0 : isKnown, isKnown);
      if (t < learned.length) learn.add(sure(learned[t]), 1 - isKnown);
    }
  }
  return {
    prior: prior.value(),
    learn: learn.value(),
    judges: [...judges].map(([model, { guess, slip }]) => ({ model, guess: guess.value(), slip: slip.value() })),
  };
}

/** Counts how often something happened and could have, beginning with the starting value, and gives its share within the limits. */
function tally(name: keyof Values, starting: Values) {
  let [count, of] = [WEIGHT * starting[name], WEIGHT];
  return {
    add(happened: number, could: number) {
      count += happened;
      of += could;
    },
    value: () => Math.min(MAX_VALUES[name], Math.max(MIN_VALUES[name], count / of)),
  };
}

/**
 * The chance that a Concept was known at each of its answers, and that it was learned between each and the
 * next, given all of them. With how likely the answers are, as a logarithm.
 */
export function forwardBackward(outcomes: Outcome[], fitted: Fitted, starting = STARTING) {
  const { prior, learn } = fitted;
  // The chance of each answer if the Concept is known, and if it isn't.
  const chances = outcomes.map(({ passed, model }) => {
    const { guess, slip } = valuesFor(fitted, starting, model);
    return passed ? { ifKnown: 1 - slip, ifNot: guess } : { ifKnown: slip, ifNot: 1 - guess };
  });

  let before = prior;
  let logLikelihood = 0;
  const forward = chances.map(({ ifKnown, ifNot }) => {
    const whole = before * ifKnown + (1 - before) * ifNot;
    const known = (before * ifKnown) / whole;
    before = known + (1 - known) * learn;
    logLikelihood += Math.log(whole);
    return { known, whole };
  });

  const known: number[] = [];
  const learned: number[] = [];
  // How well the answers after this one fit with either.
  let after = { known: 1, not: 1 };
  for (let t = outcomes.length - 1; t >= 0; t--) {
    const here = sure(forward[t]);
    if (t < outcomes.length - 1) {
      const { ifKnown, ifNot } = sure(chances[t + 1]);
      const { whole } = sure(forward[t + 1]);
      const stays = (ifKnown * after.known) / whole;
      learned.unshift((1 - here.known) * learn * stays);
      after = { known: stays, not: learn * stays + ((1 - learn) * ifNot * after.not) / whole };
    }
    known.unshift(here.known * after.known);
  }
  return { known, learned, logLikelihood };
}
