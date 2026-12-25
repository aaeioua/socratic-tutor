import { sure } from "../../../convex/checks.ts";
// Reads a file in features/ as steps to run. features/README.md says how one is written.

/** The commands of one "Run" sentence, and what must be true after the last of them. */
export type Group = {
  commands: string[];
  /** What the last command prints, in this order. */
  prints: string[][];
  /** What it doesn't print. */
  lacks: string[];
  /** What somebody has to look at the picture for. */
  pictures: string[];
  /** What its last command checks by itself, by failing if it isn't so. */
  checked: string[];
};

export type Feature = {
  /** The instance it needs. */
  model: "fake" | "claude";
  steps: { title: string; groups: Group[] }[];
};

const START_CLAUDE = "$V up --model claude";
/** Commands that fail if what they were told to expect isn't there. */
const CHECKS = /^(\$V (wait|gone|reply|finished)\b|! |npm run )/;
/** Those of them that name what they expect. */
const EXPECTATION = /^\$V (wait|gone|reply) /;

/** Throws with every fault of the file, so that none waits for a run to be found. */
export function readFeature(text: string): Feature {
  const faults: string[] = [];
  const driving = /^## Driving it with verify\.mjs\n(.*?)^## Gotchas$/ms.exec(text)?.[1];
  if (driving === undefined) throw new Error('No "Driving it with verify.mjs" before "Gotchas".');
  let model: Feature["model"] = "fake";

  const steps = driving.split("\n").flatMap((line, i, lines) => {
    if (!line.startsWith("- ")) {
      if (line && line !== "Preconditions:") faults.push(`Not a bullet: ${line}`);
      return [];
    }
    const [, name, rest] = sure(/^- (?:\*\*(.+?)\.?\*\* )?(.*)$/.exec(line));
    const title = name ?? "Precondition";
    const fault = (what: string) => void faults.push(`${title}: ${what}`);
    if (!name && lines.slice(0, i).some((before) => before.startsWith("- **"))) {
      fault("a bullet after the preconditions needs a title in bold");
    }

    const groups: Group[] = [];
    for (const { prose, spans } of sentences(sure(rest))) {
      const group = groups.at(-1);
      if (/^Run\b/.test(prose)) {
        // Only commands: a word such as "twice" would be left out of the run.
        if (!/^Run @(( and|,|, and) @)*\.$/.test(prose)) {
          fault(`a "Run" sentence has only commands, "," and "and" in it, not: ${prose}`);
        }
        for (const command of spans) checkCommand(command, fault);
        groups.push({ commands: spans, prints: [], lacks: [], pictures: [], checked: [] });
      } else if (!name && spans.includes(START_CLAUDE)) {
        model = "claude";
      } else if (spans.some((span) => span.startsWith("$V "))) {
        fault(`a command outside a "Run" sentence: ${prose}`);
      } else if (group) {
        readResult(prose, spans, group, fault);
      }
    }
    if (name && groups.length === 0) fault("runs nothing");
    const last = groups.at(-1);
    if (name && last && ![last.prints, last.lacks, last.pictures, last.checked].some((all) => all.length > 0)) {
      fault("doesn't end with what must be true");
    }
    return groups.length > 0 ? [{ title, groups }] : [];
  });
  if (faults.length > 0) throw new Error(faults.join("\n"));
  return { model, steps };
}

function readResult(prose: string, spans: string[], group: Group, fault: (what: string) => void) {
  if (/^Prints\b/.test(prose)) {
    if (spans.length === 0) fault(`give what it prints in backticks: ${prose}`);
    if (/^Prints no\b/.test(prose)) group.lacks.push(...spans);
    else group.prints.push(spans);
  } else if (/^The picture\b/.test(prose)) {
    if (!group.commands.some((command) => command.startsWith("$V proof "))) {
      fault(`no \`proof\` takes the picture: ${prose}`);
    }
    group.pictures.push(filled(prose, spans));
  } else {
    group.checked.push(filled(prose, spans));
    // A picture is taken of what was checked just before it.
    const last = group.commands.findLast((command) => !command.startsWith("$V proof "));
    if (!last || !CHECKS.test(last)) fault(`nothing checks: ${filled(prose, spans)}`);
    const expected = group.commands.filter((command) => EXPECTATION.test(command)).join("\n");
    for (const span of spans) {
      if (!expected.includes(span)) fault(`no command waits for \`${span}\``);
    }
  }
}

function checkCommand(command: string, fault: (what: string) => void) {
  const outsideQuotes = command.replaceAll(/'[^']*'/g, "''");
  if (/<[a-z][^<>]*>/i.test(outsideQuotes) || /…|\.\.\./.test(outsideQuotes.replaceAll(/"[^"]*"/g, '""'))) {
    fault(`a placeholder in \`${command}\``);
  }
  if (/\bbreak\b/.test(outsideQuotes)) {
    fault(`\`break\` hides a failure. Use \`exit 1\` in \`${command}\``);
  }
}

/** Splits at full stops. Each piece of code becomes an @, so that the ones in it don't count. */
function sentences(text: string) {
  const all: string[] = [];
  const prose = text.replaceAll(/`([^`]+)`/g, (_, code: string) => {
    all.push(code);
    return "@";
  });
  return prose.split(/(?<=\.) (?=[A-Z@])/).map((sentence) => ({
    prose: sentence,
    spans: all.splice(0, sentence.split("@").length - 1),
  }));
}

function filled(prose: string, spans: string[]) {
  let next = 0;
  return prose.replaceAll("@", () => `\`${spans[next++]}\``);
}

/** The first thing that is wrong with what a group's last command printed, if any. */
export function misprint(output: string, { prints, lacks }: Group): string | undefined {
  for (const values of prints) {
    let from = 0;
    for (const value of values) {
      const at = find(output, value, from);
      if (at < 0) return `didn't print \`${value}\`${from > 0 ? " after the ones before it" : ""}`;
      from = at + value.length;
    }
  }
  const extra = lacks.find((value) => find(output, value, 0) >= 0);
  return extra === undefined ? undefined : `printed \`${extra}\``;
}

/** Where a value is as a whole word, so that 20 isn't found in 120. */
function find(output: string, value: string, from: number) {
  const word = value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const whole = new RegExp(`${/^\w/.test(value) ? String.raw`(?<!\w)` : ""}${word}${/\w$/.test(value) ? String.raw`(?!\w)` : ""}`, "g");
  whole.lastIndex = from;
  return whole.exec(output)?.index ?? -1;
}
