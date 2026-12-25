/** Says which cases failed, how that compares with the accepted run, and whether it blocks a change. There is no overall score. */
import { CASES, GROUPS, openQuestionIn, WRONG } from "./cases";
import type { Case, Results, Try } from "./cases";
import { faultsIn } from "./checks";
import { isDone } from "./runner";
import { threadText } from "./whole";

// The mastery rules allow for passing about one wrong answer in nine.
const TOO_MANY_PASSED = 3;
// One or two cases more or fewer in a group are chance.
const REAL_DIFFERENCE = 3;
/** How often a case is tried whose result has changed. */
export const TRIES = 3;

/** Whether a case's first try ended in another way than the accepted run. Without that run, a pass is what's expected. */
export function hasChanged(one: Case, results: Results, accepted?: Results) {
  const [first] = results[one.id] ?? [];
  return first !== undefined && faultsIn(one, first).length > 0 !== hasFailed(one, accepted?.[one.id] ?? []);
}

/** Compares with the accepted run, if there is one. Without one, every failure counts as new. */
export function report(results: Results, accepted?: Results, cases = CASES) {
  const isComplete = (one: Case) => isDone(one, results[one.id], hasChanged(one, results, accepted) ? TRIES : 1);
  const done = cases.filter(isComplete);
  const failed = done.filter((one) => hasFailed(one, results[one.id]!));
  const failedBefore = done.filter((one) => hasFailed(one, accepted?.[one.id] ?? []));

  const groups = GROUPS.map((group) => {
    const inGroup = (one: Case) => one.group === group;
    const [all, now, before] = [done, failed, failedBefore].map((some) => some.filter(inGroup)) as [Case[], Case[], Case[]];
    const more = now.length - before.length;
    const change = Math.abs(more) < REAL_DIFFERENCE ? "no real difference" : more > 0 ? "WORSE" : "better";
    const compared = accepted ? `, ${before.length} in the accepted run: ${change}` : "";
    return {
      isWorse: accepted !== undefined && more >= REAL_DIFFERENCE,
      group,
      size: all.length,
      text: [
        `${group}: ${now.length} of ${all.length} failed${compared}`,
        ...now.map((one) => failureText(one, results[one.id]!)),
      ].join("\n\n"),
    };
  });

  const wrong = cases.filter(({ group }) => group === WRONG);
  const passed = wrong.filter(({ id }) => isMost(results[id] ?? [], ({ turns }) => turns[0]!.reply.kind === "right"));
  const blocked = [
    ...(passed.length >= TOO_MANY_PASSED
      ? [`${passed.length} of the ${wrong.length} wrong answers were passed: ${passed.map(({ id }) => id).join(", ")}.`]
      : []),
    ...failed.filter(({ blocks }) => blocks).flatMap((one) => {
      if (!accepted?.[one.id]) return [`"${one.id}" fails.`];
      return failedBefore.includes(one) ? [] : [`"${one.id}" fails, and didn't in the accepted run.`];
    }),
  ];

  const missing = cases.length - done.length;
  const ending = [
    ...blocked.map((why) => `BLOCKED: ${why}`),
    ...groups.filter(({ isWorse }) => isWorse).map(({ group }) => `WORSE than the accepted run: ${group}. Find out why before you merge.`),
    ...(missing > 0 ? [`Not finished: ${missing} of ${cases.length} cases have no result yet.`] : []),
  ];
  if (ending.length === 0) ending.push("Nothing blocks the change.");
  const texts = groups.filter(({ size }) => size > 0).map(({ text }) => text);
  return { text: [...texts, ending.join("\n")].join("\n\n"), blocked };
}

/** The majority counts, if there is more than one try. */
function hasFailed(one: Case, tries: Try[]) {
  return isMost(tries, (single) => faultsIn(one, single).length > 0);
}

function isMost(tries: Try[], is: (single: Try) => boolean) {
  return tries.filter(is).length > tries.length / 2;
}

/** Each try that failed, with what the tutor replied. */
function failureText(one: Case, tries: Try[]) {
  const failed = tries.map((single) => ({ ...single, faults: faultsIn(one, single) })).filter(({ faults }) => faults.length > 0);
  const often = tries.length > 1 ? ` (${failed.length} of ${tries.length} tries)` : "";
  const texts = failed.map(({ turns, grades, faults }) => {
    const [{ says, reply }] = turns as [Try["turns"][number]];
    const about = one.learner
      ? [["Thread", threadText(turns)]]
      : [["Question", openQuestionIn(one)], ["Learner", says], ["Reply", reply.sent]];
    const parts = [...about, ...grades.filter(({ yes }) => !yes).map(({ why }) => ["Grader", why])];
    const text = parts.flatMap(([name, words]) => (words ? [`${name}: ${words.trim()}`] : [])).join("\n");
    return `${faults.join("; ")}\n${text.replaceAll(/^(?=.)/gm, "    ")}`;
  });
  return `  ${one.id}${often}: ${texts.join("\n  And: ")}`;
}
