// Finds the licence texts that packages leave out: their own, and those of what is
// compiled into them. Writes notices/within.json, which the build reads. To be run again
// when the build says so. Needs the network, Git and Cargo.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compiledInto, hasOwnText, mainOf, readJson, textsIn } from "../notices/collect.ts";
import type { WithTexts, Within } from "../notices/collect.ts";

type Manifest = { version: string; license?: string; repository?: string | { url?: string }; author?: string | { name?: string }; dist: { tarball: string } };

const work = fs.mkdtempSync(path.join(os.tmpdir(), "notices-"));
process.on("exit", () => fs.rmSync(work, { recursive: true, force: true }));
const run = (command: string, args: string[], cwd = work) => execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "inherit"] });

async function get(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answers ${response.status}.`);
  return response;
}
const textAt = async (url: string) => (await get(url)).text();

async function unpacked(url: string) {
  const folder = fs.mkdtempSync(path.join(work, "archive-"));
  fs.writeFileSync(`${folder}.tgz`, Buffer.from(await (await get(url)).arrayBuffer()));
  run("tar", ["xzf", `${folder}.tgz`, "-C", folder]);
  return folder;
}

const standardText = (license: string) => textAt(`https://raw.githubusercontent.com/spdx/license-list-data/main/text/${license}.txt`);

/** For those that have their licence only where their code is kept. */
async function textsOfRepository(address: string, license = "", author?: string) {
  const [, repository] = /github\.com[/:]([^/]+\/[^/#]+?)(\.git)?([/#].*)?$/.exec(address) ?? [];
  if (!repository) throw new Error(`${address} isn't on GitHub.`);
  const names = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license", "license.md", "LICENSE-MIT", "LICENSE-APACHE"];
  const found = await Promise.all(names.map((name) => textAt(`https://raw.githubusercontent.com/${repository}/HEAD/${name}`).catch(() => undefined)));
  const texts = found.filter((text) => text !== undefined);
  if (texts.length > 0) return texts;
  // These name no owner, so they read the same everywhere.
  if (["Apache-2.0", "CC0-1.0"].includes(license)) return [await standardText(license)];
  // All that it says of its owner is who wrote it.
  if (license === "MIT" && author) return [(await standardText("MIT")).replace("<year> <copyright holders>", author)];
  throw new Error(`${address} has no licence text.`);
}

/** A package from npm. Without a version, it is the latest, which need not be the one that was compiled in. */
async function fromNpm(name: string, version = ""): Promise<WithTexts> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- npm writes it
  const manifest = JSON.parse(await textAt(`https://registry.npmjs.org/${name.replace("/", "%2F")}/${version || "latest"}`)) as Manifest;
  const texts = textsIn(await unpacked(manifest.dist.tarball));
  const { repository, author } = manifest;
  const address = (typeof repository === "string" ? repository : repository?.url) ?? NO_ADDRESS[name] ?? name;
  return {
    name,
    version,
    license: manifest.license ?? "",
    texts: texts.length > 0 ? texts : await textsOfRepository(address.replace(/^(github:)?(?=[\w-]+\/[\w.-]+$)/, "https://github.com/"), manifest.license, typeof author === "string" ? author : author?.name),
  };
}

const fromGitHub = async (name: string, version: string, license: string, files: string[]): Promise<WithTexts> => ({
  name,
  version,
  license,
  texts: await Promise.all(files.map((file) => textAt(`https://raw.githubusercontent.com/${file}`))),
});

/** The version of a package in the path of a source, as pnpm writes it. */
function versionIn(folder: string, name: string) {
  const inPath = `.pnpm/${name.replace("/", "+")}@`;
  for (const file of fs.globSync("**/*.map", { cwd: folder })) {
    const { sources = [] } = readJson<{ sources?: (string | null)[] }>(path.join(folder, file));
    const source = sources.find((one) => one?.includes(inPath));
    if (source) return /^[^_/]+/.exec(source.slice(source.indexOf(inPath) + inPath.length))?.[0];
  }
  return undefined;
}

/** Those that don't say where their code is. */
const NO_ADDRESS: Record<string, string> = { "client-only": "https://github.com/facebook/react", "zune-inflate": "https://github.com/etemesi254/zune-image" };

/** LiteParse's program for reading PDFs is in Rust and C++, and brings no licences. */
async function liteparse(version: string): Promise<WithTexts[]> {
  run("git", ["-c", "advice.detachedHead=false", "clone", "-q", "--depth", "1", "--branch", `node-v${version}`, "https://github.com/run-llama/liteparse.git"]);
  const folder = path.join(work, "liteparse");
  type Crate = { name: string; version: string; license: string | null; repository: string | null; manifest_path: string };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cargo writes it
  const { packages } = JSON.parse(run("cargo", ["metadata", "-q", "--format-version", "1"], folder)) as { packages: Crate[] };
  const targets = ["x86_64", "aarch64"].flatMap((kind) => ["--target", `${kind}-unknown-linux-gnu`]);
  const used = new Set(
    run("cargo", ["tree", "--offline", "-p", "liteparse-napi", "-e", "normal", "--prefix", "none", "--format", "{p}", ...targets], folder)
      .split("\n")
      .map((line) => line.split(" ").slice(0, 2).join(" ")),
  );
  const crates = packages.filter((crate) => used.has(`${crate.name} v${crate.version}`) && !crate.manifest_path.startsWith(folder));
  const ofCrates = crates.map(async ({ name, version: its, license, repository, manifest_path: manifest }) => {
    const texts = textsIn(path.dirname(manifest));
    return { name, version: its, license: license ?? "", texts: texts.length > 0 ? texts : await textsOfRepository(repository ?? NO_ADDRESS[name] ?? name, license ?? "") };
  });

  const read = (file: string) => fs.readFileSync(file, "utf8");
  const [, tag] = /PDFIUM_RELEASE_TAG: &str = "([^"]+)"/.exec(read(path.join(folder, "crates/pdfium-sys/build.rs"))) ?? [];
  const tesseractCrate = crates.find(({ name }) => name === "tesseract-rs");
  if (!tag || !tesseractCrate) throw new Error("LiteParse is built in another way than before.");
  const build = read(path.join(path.dirname(tesseractCrate.manifest_path), "build.rs"));
  const versionOf = (repository: string) => new RegExp(`${repository}/archive/refs/tags/([\\d.]+)\\.zip`).exec(build)?.[1] ?? "";
  const leptonica = versionOf("DanBloomberg/leptonica");
  const tesseract = versionOf("tesseract-ocr/tesseract");
  const pdfium = await unpacked(`https://github.com/run-llama/pdfium-binaries/releases/download/${encodeURIComponent(tag)}/pdfium-linux-x64.tgz`);
  const inPdfium = fs.readdirSync(path.join(pdfium, "licenses")).map((file) => read(path.join(pdfium, "licenses", file)));

  return [
    { name: "@llamaindex/liteparse", version, license: "Apache-2.0", texts: [read(path.join(folder, "LICENSE"))] },
    { name: "PDFium", version: tag, license: "LicenseRef-PDFium", texts: [read(path.join(pdfium, "LICENSE")), ...inPdfium] },
    await fromGitHub("Leptonica", leptonica, "BSD-2-Clause", [`DanBloomberg/leptonica/${leptonica}/leptonica-license.txt`]),
    await fromGitHub("Tesseract", tesseract, "Apache-2.0", [`tesseract-ocr/tesseract/${tesseract}/LICENSE`]),
    await fromGitHub("Rust's library", "", "MIT OR Apache-2.0", ["rust-lang/rust/HEAD/LICENSE-MIT", "rust-lang/rust/HEAD/LICENSE-APACHE"]),
    await fromNpm("tsup"),
    ...(await Promise.all(ofCrates)),
  ];
}

const FONTS = "Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)\nCopyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),\nwith Reserved Font Names as in the name of each KaTeX font.\n\n";

/** What the source maps don't tell. */
const NOT_IN_MAPS: Record<string, (version: string) => Promise<WithTexts[]>> = {
  "@llamaindex/liteparse": liteparse,
  esbuild: async () => [await fromGitHub("Go's library", "", "BSD-3-Clause", ["golang/go/HEAD/LICENSE"])],
  katex: async () => [
    { name: "KaTeX's fonts", version: "", license: "OFL-1.1", texts: [FONTS + (await standardText("OFL-1.1"))] },
  ],
  // Copied into its own code.
  convex: async () => [await fromNpm("long")],
  "styled-jsx": async () => [await fromNpm("source-map")],
  temml: async () => [
    await fromNpm("mhchemparser"),
    { name: "Temml's font", version: "", license: "OFL-1.1", texts: [`Made from KaTeX_Script-Regular.\n\n${FONTS}${await standardText("OFL-1.1")}`] },
  ],
  // Those in its folder `compiled` that are without a text there, and its fonts.
  next: () =>
    Promise.all(
      [
        "@babel/core", "@edge-runtime/cookies", "@edge-runtime/ponyfill", "@edge-runtime/primitives", "@modelcontextprotocol/sdk",
        "constants-browserify", "css.escape", "cssnano-preset-default", "data-uri-to-buffer", "http-proxy-agent", "https-proxy-agent",
        "image-size", "punycode", "setimmediate", "string-hash", "unistore", "geist", "bootstrap",
      ].map((name) => fromNpm(name)),
    ),
};

/** Parts of a package whose name isn't on npm, and the package that they belong to. */
const PART_OF: Record<string, string> = {
  "@babel/babel-helper-string-parser": "@babel/helper-string-parser",
  "@babel/babel-helper-validator-identifier": "@babel/helper-validator-identifier",
  "@modelcontextprotocol/core-internal": "@modelcontextprotocol/core",
};

type Locked = { version: string; dev?: boolean; os?: string[] };
const lock = readJson<{ packages: Record<string, Locked> }>("package-lock.json");
const result: Record<string, WithTexts[]> = {};
for (const [folder, { version, dev }] of Object.entries(lock.packages)) {
  // Not installed: for another kind of computer, which goes by its main package. The pattern has what the Dockerfile removes.
  if (!folder || dev || !fs.existsSync(folder)) continue;
  const name = folder.slice(folder.lastIndexOf("node_modules/") + "node_modules/".length);
  if (mainOf(name) !== name || /-musl$|^@(img|napi-rs|next|tesseract\.js-data|anthropic-ai)\/|^sharp$/.test(name)) continue;
  const inner = [...compiledInto(folder)].filter((one) => one !== name);
  const parts = (await NOT_IN_MAPS[name]?.(version)) ?? [];
  const has = new Set(parts.map((part) => part.name));
  if (!hasOwnText(folder) && !has.has(name)) parts.push(await fromNpm(name, version));
  const others = inner.filter((one) => !has.has(one));
  parts.push(...(await Promise.all(others.map(async (one) => ({ ...(await fromNpm(PART_OF[one] ?? one, versionIn(folder, one))), name: one })))));
  if (parts.length > 0) result[`${name}@${version}`] = parts;
}

const texts = [...new Set(Object.values(result).flatMap((parts) => parts.flatMap((part) => part.texts)))];
const place = new Map(texts.map((text, index) => [text, index]));
const packages = Object.fromEntries(
  Object.entries(result).map(([title, parts]) => [title, parts.map((part) => ({ ...part, texts: part.texts.map((text) => place.get(text) ?? -1) }))]),
);
fs.writeFileSync("notices/within.json", `${JSON.stringify({ texts, packages } satisfies Within, undefined, 1)}\n`);
console.log(`${Object.values(result).flat().length} parts with ${texts.length} texts.`);
