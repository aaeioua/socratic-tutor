import { ModelError } from "../convex/model";
import type { Problem } from "../convex/model";
import { openQuestionIn } from "./cases";
import type { Case, Results } from "./cases";
import { grade } from "./grader";
import type { Ask } from "./grader";
import type { openRun } from "./saved";
import { sayToTutor } from "./tutor";

const AT_ONCE = 8;

type Models = { answer?: typeof fetch; ask: Ask; log: (line: string) => void };
type Run<Result> = ReturnType<typeof openRun<Result>>;

/** Gets the results that the run doesn't have yet, and returns why any are still missing. */
export function runCases(cases: Case[], run: Run<Results[string]>, { answer, ask, log }: Models) {
  return doAll(cases, log, async (one) => {
    const { id, says, check, kinds } = one;
    let result = run.results[id];
    if (!result) {
      result = { reply: await sayToTutor(one, answer) };
      run.save(id, result);
    }
    if (!check || result.grade) return;
    const { reply } = result;
    // What it was told to do for the judgement it made, or if that is wrong, for the right one.
    const kind = reply.kind && kinds.includes(reply.kind) ? reply.kind : kinds[0]!;
    const graded = { open: openQuestionIn(one), says, policy: reply.policy[kind], reply: reply.shown, check };
    run.save(id, { reply, grade: await grade(ask, graded) });
  });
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
