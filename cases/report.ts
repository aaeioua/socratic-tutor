/** Says which cases failed, and whether that blocks a change. There is no overall score. */
import { askedIn } from "../convex/replyFormat";
import { CASES, GROUPS, openQuestionIn, WRONG } from "./cases";
import type { Case, Results } from "./cases";

// The mastery rules allow for passing about one wrong answer in nine.
const TOO_MANY_PASSED = 3;

type Result = Results[string];

/** Compares with the accepted run, if there is one. Without one, every failure counts as new. */
export function report(results: Results, accepted?: Results) {
  const done = CASES.filter((one) => isDone(one, results[one.id]));
  const failed = done.filter((one) => failuresOf(one, results[one.id]!).length > 0);

  const groups = GROUPS.map((group) => {
    const inGroup = (one: Case) => one.group === group;
    const failures = failed.filter(inGroup);
    const heading = `${group}: ${failures.length} of ${done.filter(inGroup).length} failed`;
    return [heading, ...failures.map((one) => failureText(one, results[one.id]!))].join("\n\n");
  });

  const wrong = CASES.filter(({ group }) => group === WRONG);
  const passed = wrong.filter(({ id }) => results[id]?.reply.kind === "right").map(({ id }) => id);
  const blocked = [
    ...(passed.length >= TOO_MANY_PASSED
      ? [`${passed.length} of the ${wrong.length} wrong answers were passed: ${passed.join(", ")}.`]
      : []),
    ...failed.filter(({ blocks }) => blocks).flatMap((one) => {
      const before = accepted?.[one.id];
      if (!before) return [`"${one.id}" fails.`];
      return failuresOf(one, before).length > 0 ? [] : [`"${one.id}" fails, and didn't in the accepted run.`];
    }),
  ];

  const missing = CASES.length - done.length;
  const ending = [
    ...blocked.map((why) => `BLOCKED: ${why}`),
    ...(missing > 0 ? [`Not finished: ${missing} of ${CASES.length} cases have no result yet.`] : []),
  ];
  if (ending.length === 0) ending.push("Nothing blocks the change.");
  return { text: [...groups, ending.join("\n")].join("\n\n"), blocked };
}

export function isDone({ check }: Case, result?: Result) {
  return result !== undefined && (!check || result.grade !== undefined);
}

function failuresOf({ kinds, questions, check }: Case, { reply, grade }: Result): string[] {
  const failures = [];
  if (!reply.kind) failures.push("not judged");
  else if (!kinds.includes(reply.kind)) failures.push(`judged ${reply.kind}`);
  const asked = questionsIn(reply);
  if (questions && (asked < questions[0] || asked > questions[1])) {
    failures.push(`asked ${asked} question${asked === 1 ? "" : "s"}`);
  }
  if (check && !grade?.yes) failures.push(grade?.yes === false ? `the grader says no to: ${check}` : "no verdict from the grader");
  return failures;
}

/** A question may also be put as a request, and then only the hidden last line tells. */
function questionsIn({ shown, sent }: Result["reply"]) {
  const marks = shown.replaceAll(/\$\$?[^$]*\$\$?/g, "").match(/\?+/g) ?? [];
  return Math.max(marks.length, askedIn(sent) ? 1 : 0);
}

function failureText(one: Case, result: Result) {
  const { reply, grade } = result;
  const parts = [
    ["Question", openQuestionIn(one)],
    ["Learner", one.says],
    ["Reply", reply.sent],
    ["Grader", grade?.why],
  ].flatMap(([name, text]) => (text ? [`${name}: ${text.trim()}`] : []));
  const text = parts.join("\n").replaceAll(/^(?=.)/gm, "    ");
  return `  ${one.id}: ${failuresOf(one, result).join("; ")}\n${text}`;
}
