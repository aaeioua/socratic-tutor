import { ModelError } from "../convex/model";
import type { Problem } from "../convex/model";
import type { Case, Results, Try } from "./cases";
import { gradingsOf, isGraded } from "./checks";
import { grade } from "./grader";
import type { Ask } from "./grader";
import type { openRun } from "./saved";
import { talkToTutor } from "./tutor";
import type { Turn } from "./tutor";
import { nextMessage } from "./whole";

// Each is a Claude Code of its own, with some 300 MB of memory.
const AT_ONCE = 12;

type Models = { answer?: typeof fetch; ask: Ask; learner: Ask; log: (line: string) => void };
type Run<Result> = ReturnType<typeof openRun<Result>>;

/** Tries each case until it has this many results, and returns why any are still missing. */
export function runCases(cases: Case[], run: Run<Results[string]>, { answer, ask, learner, log }: Models, times = 1) {
  const triesOf = ({ id }: Case) => run.results[id] ?? [];
  const missing = cases
    // One after another these take minutes, so they start first.
    .toSorted((a, b) => Number(b.learner !== undefined) - Number(a.learner !== undefined))
    .flatMap((one) => {
      const begun: (Try | undefined)[] = triesOf(one).filter((single) => !isGraded(one, single));
      const others = Array.from({ length: Math.max(0, times - triesOf(one).length) }, () => undefined);
      return [...begun, ...others].map((single) => ({ id: one.id, one, single }));
    });
  return doAll(missing, log, async ({ id, one, single }) => {
    let current = single;
    if (!current) {
      const next = async (turns: Turn[]) => (one.learner ? await nextMessage(learner, one.learner, turns) : undefined);
      current = { turns: await talkToTutor(one, next, answer), grades: [] };
      run.save(id, [...triesOf(one), current]);
    }
    const { turns, grades } = current;
    for (const graded of gradingsOf(one, turns).slice(grades.length)) {
      grades.push(await grade(ask, graded));
      run.save(id, triesOf(one));
    }
  });
}

/** Whether a case has been tried this often, with all the grades. */
export function isDone(one: Case, tries: Results[string] = [], times = 1) {
  return tries.length >= times && tries.every((single) => isGraded(one, single));
}

/** Does the work for each item, a few at once, until something is wrong that would stop them all. Returns what went wrong. */
export async function doAll<Item extends { id: string }>(
  items: Item[],
  log: (line: string) => void,
  work: (item: Item) => Promise<void>,
): Promise<Problem[]> {
  const waiting = [...items];
  const problems: Problem[] = [];
  let isOver = false;
  const worker = async () => {
    for (let item; !isOver && (item = waiting.shift()); ) {
      try {
        await work(item);
        log(`${item.id} done`);
      } catch (error) {
        const problem = problemIn(error);
        // The allowance is used up, or nobody is signed in.
        isOver ||= problem.until !== undefined || problem.command !== undefined;
        problems.push(problem);
        log(`${item.id} has no result: ${problem.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return problems;
}

/** Why a model gave no answer. Any other error is a fault in the cases themselves. */
function problemIn(error: unknown): Problem {
  if (!(error instanceof ModelError)) throw error;
  const { command } = error.problem;
  // The command is for the app's container, and the cases don't run in it.
  if (command) return { message: "Claude isn't signed in on this computer. Run `claude auth login`.", command };
  return error.problem;
}
