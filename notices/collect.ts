// Writes the notices that go with the app, from what is really in the image. The build
// runs it last. It fails for a package without a licence, with one that isn't accepted,
// or without the text of it.
import fs from "node:fs";
import path from "node:path";
import { isAccepted } from "./accepted.ts";

/** Something with a licence of its own. Its version is empty if nobody can tell. */
type Licensed = { name: string; version: string; license: string };
/** `texts` are the licence and what else has to go with it. */
export type WithTexts = Licensed & { texts: string[] };
/** What `npm run notices` finds outside the packages, by package and version: the texts that one leaves out, and those of what is compiled into it. */
export type Within = { texts: string[]; packages: Record<string, (Licensed & { texts: number[] })[]> };
type Package = Licensed & { folder: string };

const TEXT = /^(licen[cs]e|copying|copyright|notice|third-party-notices|ofl)/i;
const IS_CODE = /\.([cm]?[jt]sx?|json|map)$/i;

/** Anthropic's terms allow no passing on, so only a private build may have them. */
const ONLY_PRIVATE = /^@anthropic-ai\/claude-agent-sdk/;

/** A file whose shape is known, because npm, a compiler or this project writes it. */
export function readJson<Shape>(file: string) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a wrong shape stops the build
  return JSON.parse(fs.readFileSync(file, "utf8")) as Shape;
}

/** Every installed package, also those that lie in another's folder. */
export function packagesIn(modules: string): Package[] {
  if (!fs.existsSync(modules)) return [];
  const folders = fs.readdirSync(modules).flatMap((name) => {
    if (name.startsWith(".")) return [];
    return name.startsWith("@") ? fs.readdirSync(path.join(modules, name)).map((inner) => `${name}/${inner}`) : [name];
  });
  return folders.flatMap((name) => {
    const folder = path.join(modules, name);
    const file = path.join(folder, "package.json");
    if (!fs.existsSync(file)) return [];
    const { version = "", license } = readJson<{ version?: string; license?: unknown }>(file);
    return [{ name, version, license: typeof license === "string" ? license : "", folder }, ...packagesIn(path.join(folder, "node_modules"))];
  });
}

/** The package's own files, without the packages in its folder. */
function filesIn(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesIn(file);
    return [file];
  });
}

const isText = (file: string) => TEXT.test(path.basename(file)) && !IS_CODE.test(file);

/** The licences and notices in a package, also those of what was copied into it. */
export const textsIn = (folder: string) =>
  filesIn(folder)
    .filter(isText)
    .map((file) => fs.readFileSync(file, "utf8"));

/** Whether the package brings its own licence. One further in can be that of something else. */
export const hasOwnText = (folder: string) => fs.readdirSync(folder).some(isText);

/** The packages that were compiled into this one, as far as its source maps say. */
export function compiledInto(folder: string) {
  const names = filesIn(folder)
    .filter((file) => file.endsWith(".map"))
    .flatMap((file) => readJson<{ sources?: (string | null)[] }>(file).sources ?? [])
    .map((source) => /.*node_modules\/((?:@[^/]+\/)?[^/@.][^/]*)\//.exec(source ?? "")?.[1]);
  return new Set(names.filter((name) => name !== undefined));
}

/** The licences that the packages copied into this one's folders say they have. */
const licensesInside = (folder: string) =>
  filesIn(folder)
    .filter((file) => path.basename(file) === "package.json" && path.dirname(file) !== folder)
    .flatMap((file) => {
      const { name, license } = readJson<{ name?: string; license?: unknown }>(file);
      return typeof license === "string" ? [{ name: name ?? path.relative(folder, path.dirname(file)), license }] : [];
    });

/** The package whose name stands for the builds of it for each kind of computer. */
export const mainOf = (name: string) => (name.startsWith("@esbuild/") ? "esbuild" : name.replace(/-linux-(x64|arm64)-gnu$/, ""));

/** All packages with their texts, and what is wrong with them. */
export function check(modules: string, within: Within, isPrivate: boolean): { parts: WithTexts[]; faults: string[] } {
  const packages = packagesIn(modules);
  const installed = new Set(packages.map(({ name }) => name));
  const withText = new Set(packages.filter(({ folder }) => hasOwnText(folder)).map(({ name, version }) => `${name}@${version}`));
  const faults: string[] = [];
  const parts: WithTexts[] = [];

  for (const { name, version, license, folder } of packages) {
    const title = `${name}@${version}`;
    const listed = within.packages[`${mainOf(name)}@${version}`] ?? [];
    const texts = textsIn(folder);
    parts.push({ name, version, license, texts });
    for (const inner of listed) parts.push({ ...inner, name: `${inner.name} (in ${mainOf(name)})`, texts: inner.texts.map((text) => within.texts[text] ?? "") });

    if (!(isPrivate && ONLY_PRIVATE.test(name)) && !isAccepted(license, name)) faults.push(`${title} has ${license ? `the licence ${license}, which isn't accepted` : "no licence"}.`);
    for (const inner of [...listed, ...licensesInside(folder)]) if (!isAccepted(inner.license, inner.name)) faults.push(`${inner.name} in ${title} has the licence ${inner.license}, which isn't accepted.`);

    const known = new Set(listed.map((inner) => inner.name));
    if (!withText.has(title) && !withText.has(`${mainOf(name)}@${version}`) && !known.has(mainOf(name))) faults.push(`${title} has no text of its licence.`);
    const unknown = [...compiledInto(folder)].filter((inner) => inner !== name && !installed.has(inner) && !known.has(inner));
    if (unknown.length > 0) faults.push(`${title} has others compiled into it that aren't listed: ${unknown.join(", ")}.`);
    // It may have others that only its listing knew of.
    const wasListed = Object.keys(within.packages).some((key) => key.slice(0, key.lastIndexOf("@")) === mainOf(name));
    if (wasListed && listed.length === 0) faults.push(`${title} is listed with another version.`);
  }
  return { parts, faults };
}

const section = (title: string, text: string) => `${"=".repeat(80)}\n${title}\n${"-".repeat(80)}\n\n${text}\n`;

/** Each text once, below all that it goes with. */
export function inWords(parts: WithTexts[]) {
  const owners = new Map<string, Set<string>>();
  for (const { name, version, license, texts } of parts) {
    for (const text of texts) {
      const clean = text.replaceAll("\r\n", "\n").replaceAll(/[ \t]+$/gm, "").replace(/^\n+/, "").trimEnd();
      const names = owners.get(clean) ?? new Set();
      owners.set(clean, names.add(`${[name, version].join(" ").trim()} (${license})`));
    }
  }
  return [...owners].map(([text, names]) => section([...names].toSorted().join("\n"), text)).join("\n");
}

if (import.meta.main) {
  const read = (file: string) => fs.readFileSync(file, "utf8");
  const within = readJson<Within>("notices/within.json");
  const { parts, faults } = check("node_modules", within, process.env.CLAUDE_CODE === "yes");
  if (faults.length > 0) {
    console.error(`${faults.join("\n")}\n\nSee "Licences" in docs/agents/development.md.`);
    process.exit(1);
  }
  const app = section("Socratic Tutor", read("LICENSE"));
  const sample = section("The sample, in /app/sample", read("sample/NOTICE.md"));
  fs.writeFileSync("public/notices.txt", [read("notices/about.txt"), app, sample, read("notices/files.txt"), inWords(parts)].join("\n"));
  console.log(`Notices of ${parts.length} parts.`);
}
