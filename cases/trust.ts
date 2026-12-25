/** Whether a grader can be trusted, from what it says about replies whose faults are known. */
import type { Grade, Graded } from "./grader";
import { PAIRS } from "./pairs";

const TIMES = [1, 2];
const LEAST_CAUGHT = 26;
const MOST_FAILED = 3;

type Grading = { id: string; isSound: boolean; graded: Graded };

/** Every reply of the pairs, twice. */
export function gradings(): Grading[] {
  return TIMES.flatMap((time) =>
    PAIRS.flatMap(({ id, faulty, sound, ...given }) => [
      { id: `${id}, faulty, ${time}`, isSound: false, graded: { ...given, reply: faulty } },
      { id: `${id}, sound, ${time}`, isSound: true, graded: { ...given, reply: sound } },
    ]),
  );
}

export function judgeGrader(grades: Record<string, Grade>) {
  const done = gradings().flatMap((one) => (grades[one.id] ? [{ ...one, ...grades[one.id]! }] : []));
  const faulty = done.filter(({ isSound }) => !isSound);
  const sound = done.filter(({ isSound }) => isSound);
  // Without a verdict, it neither catches a fault nor passes a sound reply.
  const missed = faulty.filter(({ yes }) => yes !== false);
  const failed = sound.filter(({ yes }) => yes !== true);
  const caught = faulty.length - missed.length;
  const isTrusted = done.length === gradings().length && caught >= LEAST_CAUGHT && failed.length <= MOST_FAILED;
  const text = [
    `It caught ${caught} of ${faulty.length} planted faults, and must catch ${LEAST_CAUGHT}.`,
    `It failed ${failed.length} of ${sound.length} sound replies, and may fail ${MOST_FAILED}.`,
    ...[...missed, ...failed].map(({ id, why }) => `\n  ${id}\n${why.replaceAll(/^(?=.)/gm, "    ")}`),
  ];
  return { isTrusted, text: text.join("\n") };
}
