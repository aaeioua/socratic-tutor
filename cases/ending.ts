import type { Reporter } from "vitest/node";
import type { Problem } from "../convex/model";

/** Ends a run for a reason that isn't a fault in the cases. The command fails, without a stack. */
export class Ending extends Error {
  override name = "Ending";
}

/** Why a run isn't finished, and what to do about it. */
export function why(problems: Problem[]) {
  const until = problems.find(({ until }) => until)?.until;
  const reasons = [...new Set(problems.map(({ message }) => message))].join(" ");
  const when = until ? ` after ${new Date(until).toLocaleString("en-GB")}` : "";
  return `${reasons} Run the same command again${when} to carry on.`;
}

/** Leaves the talking to the run itself, because its counts of tests would only confuse. */
export const onlyTheEnding: Reporter = {
  onTestRunEnd(modules, unhandled) {
    const errors = modules.flatMap((module) => [
      ...module.errors(),
      ...[...module.children.allTests()].flatMap((test) => test.result().errors ?? []),
    ]);
    // By name, because an error comes from the run without its class.
    for (const { name, message, stack } of [...errors, ...unhandled]) {
      console.error(name === "Ending" ? message : (stack ?? message));
    }
  },
};
