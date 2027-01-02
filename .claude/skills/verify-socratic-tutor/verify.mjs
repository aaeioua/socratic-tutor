#!/usr/bin/env node
// Runs and drives a throwaway copy of the app. SKILL.md says how to use it.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import puppeteer from "puppeteer-core";
import { makeEpub, PNG } from "../../../tests/epub.ts";
import { asks, finds, judged, OPENROUTER_URL } from "../../../tests/fakeModel.ts";
import { COPY_PROTECTED, makePdf, NEEDS_PASSWORD, numberedWords, prose } from "../../../tests/pdf.ts";
import { groupPages, makeScan } from "../../../tests/scan.ts";
import { misprint, readFeature } from "./feature.ts";

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, "../../..");
const ENGINE = process.env.CONTAINER_ENGINE ?? "podman";
// One instance a checkout, under a name that `down` can work out again.
const ID = createHash("sha256").update(ROOT).digest("hex").slice(0, 8);
const PROJECT = `socratic-tutor-verify-${ID}`;
const IMAGE = `localhost/socratic-tutor:verify-${ID}`;
const TEMP = path.join(os.tmpdir(), PROJECT);
const STATE = path.join(TEMP, "state.json");
const FAKE = "tests/browser/compose.yaml";
// What decides how the app behaves: the image's contents and how it is started.
const INPUTS = `LICENSE notices sample convex server src convex.json next.config.mjs package.json package-lock.json
  postcss.config.mjs tsconfig.json Dockerfile .dockerignore compose.yaml compose.override.yaml
  tests/browser/compose.yaml tests/fakeModel.ts tests/fakeOpenRouter.ts tests/fakeOllama.ts`.split(/\s+/);

const commands = {
  up,
  doctor,
  run,
  down,
  open: (address) => act((page) => page.goto(new URL(address, page.app).href)),
  // As the browser's own button does. `page.goBack` would wait for a page to load.
  back: () => act((page) => page.evaluate(() => history.back())),
  click: (role, name) => act((page) => page.locator(aria(role, name)).click()),
  fill: (name, text) => act((page) => fill(page, name, text)),
  pick: (name, option) => act((page) => pick(page, name, option)),
  pdf: async (name, kind, pages) => console.log(await pdf(name, kind, pages)),
  notes: (name, kind) => console.log(notes(name, kind)),
  epub: (name, kind) => console.log(epub(name, kind)),
  photo: (name, kind) => act(async (page) => console.log(await photo(page, name, kind))),
  choose: (file) => act((page) => choose(page, file)),
  drop: (...files) => act((page) => drop(page, files)),
  project,
  press: (keys) => act((page) => press(page, keys.split("+"))),
  send,
  turn: (kind, text, question, part) => console.log(turn(kind, text, question, part)),
  aside: (text, idea, chapter) => console.log(aside(text, idea, chapter)),
  find: (lookup) => console.log(find(lookup)),
  wait: (text, seconds) => act((page) => shows(page, text, true, seconds)),
  reply: (text) => act((page) => latestReplyIs(page, text)),
  finished: () => act(finished),
  gone: (text, seconds) => act((page) => shows(page, text, false, seconds)),
  resize: (width, height) => {
    save({ ...load(), viewport: { width: Number(width), height: Number(height) } });
    return act(() => undefined);
  },
  look: () => act(async (page) => console.log(await outline(page))),
  later: (days) => act((page) => letDaysPass(page, Number(days))),
  eval: (code) => act(async (page) => console.log(JSON.stringify(await page.evaluate(code)))),
  proof,
  rows,
  signin: madeUpSignIn,
  password: (text = "") => restart({ password: text }),
  listen: (address = "") => restart({ listen: address }),
  // As server/start.ts does when Compose runs one beside the app. It sets its own again on each start.
  beside: (address = "") => convex("env", "set", "--force", `OLLAMA_BESIDE=${address}`),
  // As "Start learning" does on the first page of a new install.
  started: () => convex("run", "--identity", '{"subject":"learner"}', "firstRun:finish"),
  // Straight to the terminal, because Compose can fail and still exit 0.
  compose: (...args) => void compose(args, load(), { stdio: "inherit" }),
};

const [name = "", ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name)) {
  console.error(`Commands: ${Object.keys(commands).join(", ")}. See ${HERE}/SKILL.md`);
  process.exit(2);
}
try {
  await commands[name](...args);
  note("ok");
} catch (error) {
  note(`FAILED: ${error.message}`);
  console.error(`${name} failed: ${error.message}`);
  process.exitCode = 1;
}

// The features

/** Runs the steps in the files of these features as they are written. Stops at the first that fails. */
async function run(...names) {
  const { model, evidence } = load();
  const all = features();
  const chosen = names.length > 0 ? names : Object.keys(all).filter((name) => all[name].model === model);
  for (const name of chosen) {
    if (!all[name]) throw new Error(`There is no features/${name}.md.`);
    if (all[name].model !== model) throw new Error(`${name} needs \`up --model ${all[name].model}\`.`);
  }
  const pictures = [];
  for (const name of chosen) {
    console.log(name);
    for (const { title, groups } of all[name].steps) {
      for (const group of groups) runGroup(title, group);
      console.log(`  ok   ${title}`);
      for (const { commands, pictures: said } of groups) {
        const file = commands.findLast((command) => command.startsWith("$V proof "))?.split(" ")[2];
        pictures.push(...said.map((what) => `  ${path.join(evidence, `${file}.png`)}\n    ${what}`));
      }
    }
  }
  if (pictures.length > 0) console.log(`Not checked: open each picture.\n${pictures.join("\n")}`);
}

/** All of them, in the order of features/README.md. Fails if a file can't be run or isn't listed. */
function features() {
  const folder = path.join(HERE, "features");
  const listed = [...fs.readFileSync(path.join(folder, "README.md"), "utf8").matchAll(/^- \[.*?\]\((.*?)\.md\)/gm)];
  return Object.fromEntries(
    listed.map(([, name]) => {
      try {
        return [name, readFeature(fs.readFileSync(path.join(folder, `${name}.md`), "utf8"))];
      } catch (error) {
        throw new Error(`features/${name}.md can't be run as written.\n${error.message}`, { cause: error });
      }
    }),
  );
}

function runGroup(title, group) {
  let output = "";
  const fail = (command, why) => {
    const lines = output.trim().split("\n").map((line) => line.slice(0, 500));
    // Long enough for what `look` prints. What was just saved is first in `rows`.
    const end = lines.slice(...(/ rows /.test(command) ? [0, 5] : [-60])).join("\n");
    throw new Error(`"${title}" ${why}\n${command}\n${end}`);
  };
  for (const command of group.commands) {
    const { status, stdout } = spawnSync("bash", ["-c", `set -o pipefail; {\n${command}\n} 2>&1`], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, V: path.relative(ROOT, import.meta.filename) },
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 2 ** 28,
      timeout: 10 * 60_000,
    });
    output = stdout;
    if (status !== 0) fail(command, `failed (${status ?? "out of time"}).`);
  }
  const wrong = misprint(output, group);
  if (wrong) fail(group.commands.at(-1), wrong);
}

// The instance

async function up(flag, model = "fake") {
  if (flag && (flag !== "--model" || !["fake", "claude"].includes(model))) {
    throw new Error("Use: up [--model fake|claude]");
  }
  if (fs.existsSync(STATE) || containers().length > 0) {
    throw new Error("This checkout already has an instance. Use it, or run `down` first.");
  }
  const evidence = path.join(mainCheckout(), ".scratch/verification", `${stamp()}-${ID}`);
  fs.mkdirSync(evidence, { recursive: true });
  fs.mkdirSync(TEMP, { recursive: true });
  const state = {
    model,
    evidence,
    port: await freePort(),
    inputs: hashInputs(),
    viewport: { width: 1400, height: 900 },
  };
  save(state);
  console.log(`evidence: ${evidence}`);

  compose(["up", "-d", "--build"], state);
  const app = `http://localhost:${state.port}`;
  // Until the functions are loaded and Next.js answers, this is a 503.
  await until("The app", 180, async () => (await fetch(app)).ok);
  // So that nothing goes to the real one.
  if (model === "fake") convex("env", "set", "OPENROUTER_URL", OPENROUTER_URL);

  const log = path.join(TEMP, "firefox.log");
  const output = fs.openSync(log, "w");
  const profile = path.join(TEMP, "firefox");
  fs.mkdirSync(profile, { recursive: true });
  const firefox = spawn(
    "/usr/bin/firefox",
    ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0", "about:blank"],
    { detached: true, stdio: ["ignore", output, output] },
  );
  firefox.unref();
  save({ ...state, firefox: firefox.pid });
  const address = await until("Firefox", 30, () => /ws:\/\/\S+/.exec(fs.readFileSync(log, "utf8"))?.[0]);
  save({ ...state, firefox: firefox.pid, browser: `${String(address)}/session` });

  await act(async (page) => {
    await page.goto(app);
    await page.waitForSelector("main h1", { timeout: 15_000 });
  });
  console.log(`ready: ${app} (model: ${model})`);
}

/** Starts the instance again with this in place of the same in `.env`, and waits until it is open, or until it says that it has no password. */
async function restart(settings) {
  const state = { ...load(), ...settings };
  save(state);
  compose(["up", "-d", "--force-recreate"], state);
  await until("The app", 180, async () => {
    const answer = await fetch(`http://localhost:${state.port}`);
    if (state.listen && !state.password) return (await answer.text()).includes("without a password");
    return answer.status === (state.password ? 401 : 200);
  });
}

/** Changes nothing, except that giving a password ends a count of wrong ones. Says of each thing a proof rests on whether it holds. */
async function doctor() {
  const state = load();
  const app = `http://localhost:${state.port}`;
  const headers = state.password ? { cookie: await cookieFrom(app, state.password) } : {};
  const checks = {
    "both containers run": () => {
      const running = containers().filter(({ status }) => status.startsWith("Up"));
      return ["app", "convex"].every((service) => running.some((one) => one.service === service));
    },
    "the port is this instance's": () =>
      engine(["port", appContainer(), "3000/tcp"]).includes(`:${state.port}`),
    "the app answers": async () => (await fetch(app, { headers })).ok,
    "the app signs the Learner in": async () =>
      Boolean((await (await fetch(`${app}/auth/token`, { headers })).json()).token),
    "Convex answers and has the functions": () => readTable("projects") !== undefined,
    "the browser shows the app": () =>
      withPage(async (page) => page.url().startsWith(app) && Boolean(await page.$("main h1"))),
    "the build matches the files on disk": () => state.inputs === hashInputs(),
  };
  let failed = 0;
  for (const [check, holds] of Object.entries(checks)) {
    let result;
    try {
      result = (await holds()) ? "ok  " : "FAIL";
    } catch (error) {
      result = `FAIL (${error.message.split("\n")[0]})`;
    }
    if (result !== "ok  ") failed++;
    console.log(`${result} ${check}`);
  }
  console.log(`model: ${state.model}\nurl: ${app}\nevidence: ${state.evidence}`);
  if (failed) throw new Error(`${failed} of ${Object.keys(checks).length} checks`);
}

/** Gives the password as a device of its own, and returns its cookie. The browser's sign-in stays as it is. */
async function cookieFrom(app, password) {
  const body = new URLSearchParams({ password });
  const answer = await fetch(`${app}/sign-in`, { method: "POST", body, redirect: "manual" });
  return answer.headers.get("set-cookie")?.split(";")[0] ?? "";
}

/** Works after a failed `up` too. Leaves the evidence. */
function down() {
  const state = fs.existsSync(STATE) ? load() : { port: 0, model: "fake" };
  if (state.evidence && containers().length > 0) {
    fs.writeFileSync(path.join(state.evidence, "containers.log"), compose(["logs"], state));
  }
  if (state.firefox && commandOf(state.firefox).includes(TEMP)) process.kill(-state.firefox);
  compose(["down", "-v"], state);
  if (engine(["images", "-q", IMAGE])) engine(["image", "rm", "--no-prune", IMAGE]);
  // What builds leave behind, over 1 GB each. The last hour's may be another checkout's, still in use.
  engine(["image", "prune", "-f", "--filter", "label=app=socratic-tutor", "--filter", "until=1h"]);

  const left = [
    ...containers().map((one) => one.name),
    ...engine(["volume", "ls", "-q", "--filter", `name=${PROJECT}`]).split("\n").filter(Boolean),
  ];
  if (left.length > 0) throw new Error(`Still there: ${left.join(", ")}`);
  note("down");
  fs.rmSync(TEMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log(`removed. evidence: ${state.evidence ?? "none"}`);
}

function compose(args, state, options) {
  const files = ["compose.yaml", "compose.override.yaml"];
  if (state.model === "fake") files.push(FAKE);
  files.push(path.relative(ROOT, path.join(HERE, "compose.yaml")));
  const chosen = files.flatMap((file) => ["-f", file]);
  return engine(["compose", "-p", PROJECT, ...chosen, ...args], {
    // These also without one, or those in this folder's .env would count.
    env: { ...process.env, PORT: String(state.port), PASSWORD: state.password ?? "", LISTEN: state.listen ?? "", COMPOSE_PROFILES: "", VERIFY_IMAGE: IMAGE },
    ...options,
  });
}

function engine(args, options = {}) {
  try {
    const settings = { cwd: ROOT, encoding: "utf8", stdio: "pipe", maxBuffer: 2 ** 28 };
    return execFileSync(ENGINE, args, { ...settings, ...options })?.trim();
  } catch (error) {
    const said = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim().split("\n").slice(-30);
    throw new Error(`${ENGINE} ${args.join(" ")}\n${said.join("\n") || error.message}`, { cause: error });
  }
}

function containers() {
  const label = "com.docker.compose";
  const format = `{{.Names}}|{{.Status}}|{{.Label "${label}.service"}}`;
  return engine(["ps", "-a", "--filter", `label=${label}.project=${PROJECT}`, "--format", format])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, status, service] = line.split("|");
      return { name, status, service };
    });
}

function appContainer() {
  return containers().find(({ service }) => service === "app")?.name ?? "(no app container)";
}

/** Reads a table with Convex's own tool: a second view, beside what the page says. */
function rows(table) {
  console.log(readTable(table));
}

function readTable(table) {
  return convex("data", table, "--limit", "100", "--format", "jsonl");
}

/** Runs Convex's own tool in the app's container. */
function convex(...args) {
  const command = `CI=1 HOME=/tmp CONVEX_SELF_HOSTED_URL=http://convex:3210 \
    CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat /keys/admin_key) \
    node_modules/.bin/convex "$@"`;
  return engine(["exec", appContainer(), "sh", "-c", command, "sh", ...args]);
}

// The page

async function act(action) {
  await withPage(async (page) => {
    await action(page);
    note(`at ${page.url()}`);
  });
}

async function withPage(action) {
  const state = load();
  if (!state.browser) throw new Error("There is no browser. Run `down`, then `up`.");
  const browser = await puppeteer.connect({
    browserWSEndpoint: state.browser,
    protocol: "webDriverBiDi",
    defaultViewport: null,
  });
  try {
    const page = (await browser.pages())[0];
    page.app = `http://localhost:${state.port}`;
    page.setDefaultTimeout(10_000);
    await page.setViewport(state.viewport);
    return await action(page);
  } finally {
    await browser.disconnect();
  }
}

/** Moves the open page's clock on, until the page is loaded again. The app's own stays. */
/** Signs the app in with a sign-in that Claude Code takes for a real one until it is used. */
function madeUpSignIn(days) {
  if (load().model !== "claude") throw new Error("It needs `up --model claude`.");
  if (!Number(days)) throw new Error("Give the days until it ends, below 0 for one that has ended.");
  const now = Date.now();
  const claudeAiOauth = {
    accessToken: "made-up",
    refreshToken: "made-up",
    expiresAt: now + 60 * 60 * 1000,
    refreshTokenExpiresAt: now + Number(days) * 24 * 60 * 60 * 1000,
    scopes: ["user:inference"],
    subscriptionType: "pro",
  };
  const write = 'cat > "$0" && chmod 644 "$0"';
  compose(["exec", "-T", "app", "sh", "-c", write, "/claude/.credentials.json"], load(), {
    input: JSON.stringify({ claudeAiOauth }),
  });
}

async function letDaysPass(page, days) {
  if (!(days > 0)) throw new Error("Give a number of days.");
  await page.evaluate((time) => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + time;
  }, days * 24 * 60 * 60 * 1000);
}

function aria(role, name) {
  if (!role || !name) throw new Error("Give a role and an accessible name.");
  // For a control whose name has two lines, which can't be asked for.
  if (role === "text") return `::-p-text(${name})`;
  return `::-p-aria([role='${role}'][name=${JSON.stringify(name)}])`;
}

/** As if pasted over what is there. Typed out, a new line would be Enter, which sends. */
async function fill(page, name, text) {
  // Browsers give a field that hides its text no role.
  const isHidden = name === "Password" || name === "OpenRouter key";
  const selector = isHidden ? "input[type=password]" : aria("textbox", name);
  const box = await page.locator(selector).waitHandle();
  await box.focus();
  await box.evaluate((element) => element.select());
  await page.evaluate((pasted) => {
    document.execCommand(pasted ? "insertText" : "delete", false, pasted);
  }, text);
}

/** Chooses in a list, by the start of what the option says. */
async function pick(page, name, option) {
  const list = await page.locator(aria("combobox", name)).waitHandle();
  const value = await list.evaluate((element, text) => [...element.options].find((one) => one.text.trimStart().startsWith(text))?.value, option);
  if (value === undefined) throw new Error(`"${name}" has no option that starts with "${option}".`);
  await list.select(value);
}

/** Makes a PDF of the given kind to add, and returns where it is. */
async function pdf(name, kind = "text", pages = "3") {
  // Page numbers at the top, starting at 5, as if from the middle of a book.
  const text = Array.from({ length: Number(pages) }, (_, i) => [
    { text: String(i + 5), x: 520, y: 40 },
    ...prose(numberedWords(250, `p${i + 1}w`)),
  ]);
  // More pieces of text on one page than Convex takes in one list.
  const dots = Array.from({ length: 9000 }, (_, i) => ({
    text: String(i),
    x: 10 + (i % 60) * 60,
    y: 100 + Math.floor(i / 60) * 20,
  }));
  const outline = ["Preface", "Groups", "Rings", "Answers", "Index"].map((title, i) => ({
    level: 1,
    title,
    page: Math.floor((i * text.length) / 5),
  }));
  // Every page has formulas, and the scripted model refuses the second, which is wider than it is high.
  const formulas = text.map((page) => [...page, { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 600 }]);
  // So many lines on top of each other, lower on each page, that the pages are fetched one by one.
  const heavy = text.map((_, i) =>
    Array.from({ length: 3000 }, () => ({ text: `Page ${i + 5} of a heavy book.`, x: 72, y: 100 * (i + 1) })),
  );
  const kinds = {
    text: () => makePdf(text),
    book: () => makePdf(text, { outline }),
    scan: () => makePdf(text, { scan: true }),
    formulas: () => makePdf(formulas, { widths: { 1: 900 } }),
    "no-text": () => makePdf(text.map(() => []), { scan: true }),
    pictures: () => makeScan(groupPages(Number(pages))),
    german: () => makeScan(groupPages(Number(pages), "german")),
    password: () => makePdf(text, { encrypt: NEEDS_PASSWORD }),
    protected: () => makePdf(text, { encrypt: COPY_PROTECTED }),
    damaged: () => makePdf(text).subarray(0, 60),
    large: () => makePdf(text, { padding: 67_000_000 }),
    dense: () => makePdf([dots], { size: [3700, 3200] }),
    heavy: () => makePdf(heavy),
    other: () => Buffer.from("Only some notes."),
  };
  if (!name || !Object.hasOwn(kinds, kind)) {
    throw new Error(`Use: pdf <name> [${Object.keys(kinds).join("|")}] [pages]`);
  }
  const folder = path.join(TEMP, "files");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.pdf`);
  fs.writeFileSync(file, await kinds[kind]());
  return file;
}

/** Makes a Markdown or text file of the given kind to add, and returns where it is. */
function notes(name, kind = "markdown") {
  const paragraph = (word) => `${numberedWords(250, word).join(" ")}.`;
  const kinds = {
    markdown: [
      ".md",
      [
        "# Groups",
        `${numberedWords(60, "group").join(" ")}.`,
        "## Orders",
        "The order of a *subgroup* divides $|G|$.",
        "| group | order |\n|---|---|\n| $S_3$ | 6 |",
        '```py\nprint("order")\n```',
        paragraph("order"),
        "# Rings",
        "<script>document.title = 'taken'</script>\n![A circle](https://evil.example/b.png)",
        paragraph("ring"),
      ].join("\n\n"),
    ],
    plain: [".txt", ["Two operations make a ring.", paragraph("ring")].join("\n\n")],
    empty: [".txt", " \n"],
    "not-text": [".txt", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13])],
  };
  if (!name || !Object.hasOwn(kinds, kind)) throw new Error(`Use: notes <name> [${Object.keys(kinds).join("|")}]`);
  const [ending, content] = kinds[kind];
  const folder = path.join(TEMP, "files");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}${ending}`);
  fs.writeFileSync(file, content);
  return file;
}

/** Makes an EPUB of two pages to add, or one that the app refuses, and returns where it is. */
function epub(name, kind = "book") {
  const paragraph = (word) => `<p>${numberedWords(250, word).join(" ")}.</p>`;
  const locked = '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>';
  const book = (files) =>
    makeEpub({
      title: name,
      pages: {
        "groups.xhtml": `<h1>Groups</h1><p>The order of a subgroup divides <m:math><m:mfrac><m:mi>a</m:mi><m:mi>b</m:mi></m:mfrac></m:math>. See <a href="rings.xhtml#ideals">ideals</a>.</p><p><img src="square.png" alt="A square" width="80" height="80"/></p><script>document.title = "taken"</script>${paragraph("group")}`,
        "rings.xhtml": `<h1>Rings</h1>${paragraph("ring")}<h2 id="ideals">Ideals</h2><p>An ideal absorbs products.</p><img src="https://evil.example/a.png" alt="A circle"/>${paragraph("ideal")}`,
      },
      contents: [["Groups", "groups.xhtml"], ["Rings", "rings.xhtml", [["Ideals", "rings.xhtml#ideals"]]]],
      files: { "OPS/square.png": PNG, ...files },
    });
  const kinds = {
    book: () => book({}),
    protected: () => book({ "META-INF/encryption.xml": locked }),
    damaged: () => book({}).slice(0, 900),
  };
  if (!name || !Object.hasOwn(kinds, kind)) throw new Error(`Use: epub <name> [${Object.keys(kinds).join("|")}]`);
  const folder = path.join(TEMP, "files");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.epub`);
  fs.writeFileSync(file, kinds[kind]());
  return file;
}

/** Has the browser make a large photo of made-up handwriting, and returns where it is. */
async function photo(page, name, kind = "upright") {
  const kinds = { upright: [3000, 4000], wide: [4000, 3000], square: [3000, 3000] };
  if (!name || !Object.hasOwn(kinds, kind)) throw new Error(`Use: photo <name> [${Object.keys(kinds).join("|")}]`);
  const base64 = await page.evaluate((width, height) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d");
    context.fillStyle = "#e9e4d6";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#1d2a5c";
    context.font = "italic 300px cursive";
    context.fillText("From x² = 9", 300, 900);
    context.fillText("so x = ~", 300, 1500);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
  }, ...kinds[kind]);
  const folder = path.join(TEMP, "files");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.jpg`);
  fs.writeFileSync(file, Buffer.from(base64, "base64"));
  return file;
}

/** As if picked in the window that "Choose a file" or "Add photos" opens. */
async function choose(page, file) {
  const input = await page.waitForSelector("main input[type=file]");
  await input.uploadFile(path.resolve(file));
}

async function drop(page, files) {
  const given = files.map((file) => [path.basename(file), fs.readFileSync(file, "base64")]);
  const input = await page.waitForSelector("main input[type=file]");
  await input.evaluate((element, given) => {
    const dataTransfer = new DataTransfer();
    for (const [name, base64] of given) {
      dataTransfer.items.add(new File([Uint8Array.fromBase64(base64)], name));
    }
    const event = new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true });
    element.parentElement.dispatchEvent(event);
  }, given);
}

/** Starts a Project from a PDF with its name, and opens it ready for a message. */
async function project(name) {
  await act(async (page) => {
    await page.goto(`${page.app}/new`);
    await choose(page, await pdf(name));
    await shows(page, ", 1 chapter", true);
    await page.goto(page.url().replace(/\/sources\/.*/, ""));
    await shows(page, "Write a message to start a thread.", true);
  });
}

/** The last key, with the ones before it held down: Shift+Enter. */
async function press(page, keys) {
  const last = keys.pop();
  for (const key of keys) await page.keyboard.down(key);
  await page.keyboard.press(last);
  for (const key of keys) await page.keyboard.up(key);
}

/** The script of a reply on a Concept: how the message is judged, then what the Learner sees. */
function turn(kind, text, question, part = "1") {
  if (!kind || !text) throw new Error("Use: turn <kind> <text> [question] [part]");
  return JSON.stringify([judged(kind), 1500, text, 1500, ...(question ? [asks(Number(part), question)] : [])]);
}

/** The script of a reply to a question about something that isn't on the map, with the Chapter that covers it if there is one. */
function aside(text, idea, chapter) {
  if (!text || !idea) throw new Error("Use: aside <text> <idea> [chapter]");
  return JSON.stringify([judged("asks_fact", { missing: idea, chapter }), text]);
}

/** The script of what comes in place of a reply that looks something up first. */
function find(lookup) {
  if (!lookup) throw new Error(`Use: find '{"search": ["..."]}'`);
  return JSON.stringify([finds(JSON.parse(lookup))]);
}

/** Sends a message, with a script that tells the fake model how to answer it, after one for each lookup. */
async function send(text, ...scripts) {
  for (const script of scripts) JSON.parse(script);
  const message = [text, ...scripts.map((script) => `\`\`\`script\n${script}\n\`\`\``)].join("\n");
  await act(async (page) => {
    await fill(page, "Your message", message);
    await page.locator(aria("button", "Send")).click();
    // The box empties once the message is saved, and its reply has begun by then.
    const outcome = await page.waitForFunction(() => {
      const refusal = document.querySelector("form [role=alert]")?.innerText;
      return refusal ?? (document.querySelector("textarea")?.value === "" && "sent");
    });
    const said = await outcome.jsonValue();
    if (said !== "sent") throw new Error(`The app refused it: ${said}`);
  });
}

async function shows(page, text, wanted, seconds = 15) {
  // There is no body for a moment while one page gives way to the next.
  const found = (text, wanted) => document.body !== null && document.body.innerText.includes(text) === wanted;
  await page.waitForFunction(found, { timeout: Number(seconds) * 1000 }, text, wanted);
}

/** Unlike `shows`, can't be met by the script inside the Learner's own message. */
async function latestReplyIs(page, text) {
  const matches = (text) => {
    const replies = document.querySelectorAll("li[aria-label='Tutor'] .markdown");
    return [...replies].at(-1)?.innerText.trim() === text;
  };
  await page.waitForFunction(matches, { timeout: 15_000 }, text);
}

/** Whether it ended well or not: no reply is being written in the open Thread. */
async function finished(page) {
  await page.waitForFunction(() => {
    const status = document.querySelector("main p[role=status]");
    return document.querySelector("main ol li") && status?.innerText === "";
  });
}

/** The visible text, then everything that can be pressed or filled in. */
async function outline(page) {
  const { text, controls } = await page.evaluate(() => {
    const visible = [...document.querySelectorAll("a, button, input, textarea, select, [role=tab]")]
      .filter((element) => element.checkVisibility());
    return {
      text: document.body.innerText,
      controls: visible.map((element) => {
        const roles = { A: "link", BUTTON: "button", INPUT: "textbox", TEXTAREA: "textbox", SELECT: "combobox" };
        const isRadio = element.type === "radio";
        const role = element.getAttribute("role") ?? (isRadio ? "radio" : roles[element.tagName]);
        const label = element.ariaLabel ?? element.labels?.[0]?.innerText ?? element.innerText;
        const states = ["aria-current", "aria-expanded", "aria-selected", "aria-invalid"]
          .filter((name) => element.hasAttribute(name))
          .map((name) => `${name}=${element.getAttribute(name)}`);
        if (element.disabled) states.push("disabled");
        if (isRadio && element.checked) states.push("checked");
        if (element.value && !isRadio) states.push(`value=${JSON.stringify(element.selectedOptions?.[0].text ?? element.value)}`);
        return [role, JSON.stringify(label.trim()), ...states].join(" ");
      }),
    };
  });
  return `${page.url()}\n\n${text}\n\n--- controls\n${controls.join("\n")}`;
}

async function proof(label) {
  if (!/^[\w-]+$/.test(label ?? "")) throw new Error("Give a name such as create-project.");
  const file = path.join(load().evidence, label);
  await act(async (page) => {
    fs.writeFileSync(`${file}.txt`, `${await outline(page)}\n`);
    await page.screenshot({ path: `${file}.png` });
  });
  console.log(`${file}.png\n${file}.txt`);
}

// Odds and ends

function load() {
  if (!fs.existsSync(STATE)) throw new Error("This checkout has no instance. Run `up` first.");
  return JSON.parse(fs.readFileSync(STATE, "utf8"));
}

function save(state) {
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
}

/** Keeps every command and how it went beside the screenshots. */
function note(what) {
  if (!fs.existsSync(STATE)) return;
  const command = [name, ...args].join(" ").slice(0, 1000);
  const line = `${new Date().toISOString()} ${command} -> ${what}\n`;
  fs.appendFileSync(path.join(load().evidence, "transcript.log"), line);
}

function hashInputs() {
  const listed = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...INPUTS];
  const files = execFileSync("git", listed, { cwd: ROOT, encoding: "utf8" }).split("\0");
  const hash = createHash("sha256");
  for (const file of new Set(files.filter(Boolean).sort())) {
    const full = path.join(ROOT, file);
    hash.update(file).update(fs.existsSync(full) ? fs.readFileSync(full) : "gone");
  }
  return hash.digest("hex");
}

/** Evidence goes there because removing a worktree would take its own copy along. */
function mainCheckout() {
  const ask = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
  return path.dirname(execFileSync("git", ask, { cwd: ROOT, encoding: "utf8" }).trim());
}

function stamp() {
  return new Date().toISOString().slice(0, 19).replaceAll(":", "-");
}

function commandOf(pid) {
  try {
    return execFileSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8" });
  } catch {
    return "";
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer().on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function until(what, seconds, isReady) {
  const giveUp = Date.now() + seconds * 1000;
  for (;;) {
    const result = await Promise.resolve().then(isReady).catch(() => undefined);
    if (result) return result;
    if (Date.now() > giveUp) throw new Error(`${what} wasn't ready within ${seconds} seconds.`);
    await sleep(300);
  }
}
