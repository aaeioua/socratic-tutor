import fs from "node:fs";
import { expect, test } from "vitest";
import { misprint, readFeature } from "../.claude/skills/verify-socratic-tutor/feature";
import type { Group } from "../.claude/skills/verify-socratic-tutor/feature";

const FOLDER = ".claude/skills/verify-socratic-tutor/features/";
const files = fs.readdirSync(FOLDER).filter((file) => file !== "README.md");

/** A feature's file with these bullets, and nothing else that matters here. */
const file = (...bullets: string[]) => `# Threads

## Driving it with verify.mjs

Preconditions:

${bullets.map((bullet) => `- ${bullet}`).join("\n")}

## Gotchas
`;

test.each(files)("%s can be run as it is written", (name) => {
  expect(readFeature(fs.readFileSync(FOLDER + name, "utf8")).steps).not.toEqual([]);
});

test("every file is in the list of features", () => {
  const list = fs.readFileSync(`${FOLDER}README.md`, "utf8");
  const listed = [...list.matchAll(/^- \[.*?\]\((.*?)\)/gm)].map(([, name]) => name);
  expect(new Set(listed)).toEqual(new Set(files));
});

test("a step has its commands, and what they print or must be looked at for", () => {
  const { model, steps } = readFeature(
    file(
      'A new Project is open. Run `$V project "A"`.',
      '**Two.** In a new Thread. Run `$V open /`, `$V wait "New. Then"` and `$V proof two`. `New. Then` shows. The picture is dark. Run `$V look`. Prints `b` before `a`. Prints no `c`.',
    ),
  );
  expect(model).toBe("fake");
  expect(steps.map(({ title }) => title)).toEqual(["Precondition", "Two"]);
  expect(steps[1]!.groups).toEqual([
    {
      commands: ["$V open /", '$V wait "New. Then"', "$V proof two"],
      prints: [],
      lacks: [],
      pictures: ["The picture is dark."],
      checked: ["`New. Then` shows."],
    },
    { commands: ["$V look"], prints: [["b", "a"]], lacks: ["c"], pictures: [], checked: [] },
  ]);
});

test("a file that needs the real model says so", () => {
  expect(readFeature(file("It was started with `$V up --model claude`.")).model).toBe("claude");
});

test.each([
  ["nothing checks the result", "**A.** Run `$V click button \"Go\"`. The page changes.", "nothing checks"],
  ["the result names something that isn't checked", '**A.** Run `$V wait "One"`. `Two` shows.', "no command waits for `Two`"],
  ["there is no result", '**A.** Run `$V wait "One"`.', "doesn't end with what must be true"],
  ["a step runs nothing", "**A.** Only the developer can do this.", "runs nothing"],
  ["it doesn't say what is printed", "**A.** Run `$V look`. Prints the page.", "in backticks"],
  ["no picture is taken", '**A.** Run `$V wait "One"`. The picture is dark.', "no `proof`"],
  ["words change what is to be run", '**A.** Run `$V click button "Next"` three times. The end.', "has only commands"],
  ["a comma is missing", '**A.** Run `$V finished` `$V wait "One"`. It shows.', "has only commands"],
  ["a command has a placeholder", '**A.** Run `$V choose <file>` and `$V wait "One"`. It shows.', "a placeholder"],
  ["a command is left out", '**A.** Run `$V wait "One"`. It shows. `$V look` too.', "outside a \"Run\" sentence"],
  ["a loop hides a failure", '**A.** Run `for i in 1; do $V look || break; done` and `$V finished`. It ends.', "`break` hides"],
])("a file is refused if %s", (_, bullet, fault) => {
  expect(() => readFeature(file(bullet))).toThrow(fault);
});

test("what is printed is compared in order, and by whole words", () => {
  const group: Group = { commands: [], prints: [["20", "Rings"]], lacks: ["Groups"], pictures: [], checked: [] };
  expect(misprint("20 Rings", group)).toBeUndefined();
  expect(misprint("120 Rings", group)).toBe("didn't print `20`");
  expect(misprint("Rings 20", group)).toBe("didn't print `Rings` after the ones before it");
  expect(misprint("20 Rings Groups", group)).toBe("printed `Groups`");
});
