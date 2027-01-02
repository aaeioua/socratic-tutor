// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { isAccepted } from "./accepted";
import { check, inWords } from "./collect";
import type { Within } from "./collect";

let modules: string;
beforeEach(() => void (modules = fs.mkdtempSync(path.join(os.tmpdir(), "notices-test-"))));
afterEach(() => fs.rmSync(modules, { recursive: true }));

const NOTHING: Within = { texts: [], packages: {} };

/** Installs a package with these files. */
function install(name: string, license: string | undefined, files: Record<string, string>, version = "1.0.0") {
  for (const [file, text] of Object.entries({ ...files, "package.json": JSON.stringify({ name, version, license }) })) {
    const at = path.join(modules, name, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
}
const faults = (within = NOTHING, isPrivate = false) => check(modules, within, isPrivate).faults;
const notices = (within = NOTHING) => inWords(check(modules, within, false).parts);
const mapOf = (...sources: string[]) => JSON.stringify({ version: 3, sources });

test("the notices have the text of each package, of one in another's folder, and of files copied into one", () => {
  install("a", "MIT", { LICENSE: "Text of a", "node_modules/b/package.json": '{"version":"2.0.0","license":"ISC"}', "node_modules/b/license.md": "Text of b" });
  install("@scope/c", "Apache-2.0", { LICENSE: "Text of c", "fonts/LICENSE_FONT": "Text of a font", "dist/license.js": "code" });
  expect(faults()).toEqual([]);
  for (const text of ["a 1.0.0 (MIT)", "Text of a", "b 2.0.0 (ISC)", "Text of b", "@scope/c 1.0.0 (Apache-2.0)", "Text of c", "Text of a font"]) expect(notices()).toContain(text);
  expect(notices()).not.toContain("code");
});

test("a text that several have stands once, below all their names", () => {
  install("a", "MIT", { LICENSE: "The same\r\n" });
  install("b", "MIT", { LICENSE: "The same" });
  expect(notices().match(/The same/g)).toHaveLength(1);
  expect(notices()).toMatch(/a 1\.0\.0 \(MIT\)\nb 1\.0\.0 \(MIT\)/);
});

test.each([
  ["has no licence", undefined, "a@1.0.0 has no licence."],
  ["has one that isn't accepted", "GPL-3.0-only", "a@1.0.0 has the licence GPL-3.0-only, which isn't accepted."],
  ["names a file in place of one", "SEE LICENSE IN README.md", "a@1.0.0 has the licence SEE LICENSE IN README.md, which isn't accepted."],
])("a package is refused if it %s", (_, license, fault) => {
  install("a", license, { LICENSE: "Text" });
  expect(faults()).toEqual([fault]);
});

test("a package without a text is refused, also if only something inside it has one, until the text is listed", () => {
  install("a", "MIT", { "src/copied/LICENSE": "Of something else" });
  expect(faults()).toEqual(["a@1.0.0 has no text of its licence."]);
  const listed: Within = { texts: ["Text of a"], packages: { "a@1.0.0": [{ name: "a", version: "1.0.0", license: "MIT", texts: [0] }] } };
  expect(faults(listed)).toEqual([]);
  expect(notices(listed)).toContain("Text of a");

  install("a", "MIT", {}, "1.1.0");
  expect(faults(listed)).toContain("a@1.1.0 is listed with another version.");
});

test("what is compiled into a package has to be installed or listed, with a licence that is accepted", () => {
  install("a", "MIT", { LICENSE: "Text", "dist/a.js.map": mapOf("../src/a.ts", "../node_modules/b/b.js", "../node_modules/.pnpm/@c+d@1.0.0/node_modules/@c/d/index.js") });
  install("b", "MIT", { LICENSE: "Text" });
  expect(faults()).toEqual(["a@1.0.0 has others compiled into it that aren't listed: @c/d."]);
  const listed = (license: string): Within => ({ texts: ["Text of d"], packages: { "a@1.0.0": [{ name: "@c/d", version: "1.0.0", license, texts: [0] }] } });
  expect(faults(listed("ISC"))).toEqual([]);
  expect(notices(listed("ISC"))).toContain("@c/d (in a) 1.0.0 (ISC)");
  expect(faults(listed("GPL-3.0-only"))).toEqual(["@c/d in a@1.0.0 has the licence GPL-3.0-only, which isn't accepted."]);
});

test("a package is refused for what was copied into it, if that says it has a licence that isn't accepted", () => {
  install("a", "MIT", { LICENSE: "Text", "compiled/b/package.json": '{"name":"b","license":"MPL-2.0"}', "compiled/c/package.json": '{"name":"c","license":"ISC"}', "esm/package.json": '{"type":"module"}' });
  expect(faults()).toEqual(["b in a@1.0.0 has the licence MPL-2.0, which isn't accepted."]);
});

test("a build for one kind of computer goes by the text of its main package", () => {
  install("esbuild", "MIT", { "LICENSE.md": "Text" });
  install("@esbuild/linux-x64", "MIT", {});
  expect(faults()).toEqual([]);
});

test("Claude Code is refused in the published build, and not in a private one", () => {
  install("@anthropic-ai/claude-agent-sdk", "SEE LICENSE IN README.md", { "LICENSE.md": "Terms" });
  expect(faults()).toHaveLength(1);
  expect(faults(NOTHING, true)).toEqual([]);
});

test.each([
  ["MIT", true],
  ["(MPL-2.0 OR Apache-2.0)", true],
  ["MIT/Apache-2.0", true],
  ["(MIT OR GPL-3.0) AND ISC", true],
  ["MIT AND GPL-3.0", false],
  ["GPL-3.0 AND (MIT OR ISC)", false],
  ["Apache-2.0 WITH LLVM-exception OR GPL-2.0", true],
  ["GPL-2.0 WITH Classpath-exception-2.0", false],
  ["CC-BY-4.0", false],
  ["", false],
  ["MIT (", false],
])("the licence %j is accepted: %s", (license, accepted) => {
  expect(isAccepted(license, "a")).toBe(accepted);
});

test("a licence that was looked at for one package holds only for that one", () => {
  expect(isAccepted("CC-BY-4.0", "caniuse-lite")).toBe(true);
  expect(isAccepted("CC-BY-4.0", "other")).toBe(false);
});
