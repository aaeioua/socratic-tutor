// What an Export has in it, made as the page makes it from what the public functions give.
import { getFunctionName } from "convex/server";
import type { FunctionReference } from "convex/server";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withConcepts } from "../tests/conceptMap";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { exportProject } from "../src/lib/export-project";
import { api } from "./_generated/api";
import type { Kind } from "./policy";
import { dayIn } from "./reviewDates";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;
type Json = { concepts: { _id: string; name: string }[]; links: object[]; sources: object[]; goal?: string };
type Log = { entries: { concept: string; entry: { type: string } }[] };

const reply = (kind: Kind, asked = "", shown = "The reply."): Step[] => [judged(kind), shown, asked];

/**
 * The Export of a Project: the name of the zip, and each file in it by its name. `meanwhile` is done in another tab, just
 * before the page first asks for what it names.
 */
async function exported(app: App, project: App["project"], name = "Algebra", meanwhile: Record<string, () => Promise<unknown>> = {}) {
  const photoAt = async (url: string) => new TextEncoder().encode(`photo at ${url}`);
  const left = new Map(Object.entries(meanwhile));
  const query = async (asked: FunctionReference<"query">, args: object) => {
    const asksFor = getFunctionName(asked);
    const change = left.get(asksFor);
    left.delete(asksFor);
    await change?.();
    return (await app.learner.query(asked, args)) as unknown;
  };
  // Of the same form, which TypeScript can't tell.
  const learner = { query: query as never };
  const made = await exportProject(learner, { _id: project, name }, photoAt);
  const files: Record<string, string> = {};
  for (const [name, content] of Object.entries(unzipSync(new Uint8Array(await made.zip.arrayBuffer())))) files[name] = strFromU8(content);
  return {
    name: made.name,
    files,
    threads: Object.keys(files).filter((name) => /^threads\/[^/]+\.md$/.test(name)),
    page: files["learner-model.html"]!,
    map: JSON.parse(files["concept-map.json"]!) as Json,
    log: JSON.parse(files["log.json"]!) as Log,
  };
}

/** What the page says once it is opened, without its tags and its formulas. */
const textOf = (page: string) =>
  page.replace(/<head>.*?<\/head>/s, "").replaceAll(/<math.*?<\/math>/gs, "").replaceAll(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ");

test("a Thread is a text with who wrote what, its maths, its photos and its Citations", async () => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("So $gN = Ng$?", reply("asks_fact", "", String.raw`Yes, \(gN = Ng\) [p. 126 "its cosets agree"]. And so on [p. 127 "nothing of the kind"].`));

  const { files, threads } = await exported(app, app.project);

  expect(threads).toEqual(["threads/001 Normal Subgroups.md"]);
  const [photo] = Object.keys(files).filter((name) => name.endsWith(".jpg"));
  expect(files[photo!]).toMatch(/^photo at http/);
  expect(files[threads[0]!]).toBe(`# Normal Subgroups

Started on 1 Jan 2027.

## You

> Hi

## Tutor

> Let's begin. Is N normal?

## You

![Photo 1](photos/${photo!.split("/").at(-1)})

> So $gN = Ng$?

## Tutor

> Yes, $gN = Ng$ (p. 126). And so on (p. 127).

Cited here:

- Judson, p. 126: “its cosets agree”
- Judson, p. 127: “nothing of the kind” (these words weren't found there)
`);
});

test("replies that were stopped or cut off and messages without a reply say so, and can't swallow what follows", async () => {
  const app = await learnerWithQuestion();
  app.willAnswer([judged("other"), "```\nlet x", 60_000, "never"]);
  await app.send("Show me code");
  await seconds(1);
  await app.stop();
  await app.says("Go on", [judged("other"), "And $$\nx = "]);
  await app.t.run(async (ctx) => {
    const all = await ctx.db.query("messages").collect();
    await ctx.db.patch(all.at(-1)!._id, { status: "cut_off" });
    await ctx.db.insert("messages", { owner: "learner", thread: app.thread, n: 100, role: "learner", shown: "Still there?", sent: "", status: "waiting" });
  });

  const { files, threads } = await exported(app, app.project);

  const text = files[threads[0]!]!;
  expect(text).toContain("> ```\n> let x\n\n*Stopped before it was finished.*\n\n## You\n\n> Go on");
  expect(text).toContain("x =\n\n*Cut off before it was finished.*\n\n## You\n\n> Still there?\n\n*This got no reply.*\n");
  expect(text).not.toContain('"kind"');
});

test("the Learner Model is a page with each Concept, its Parts, the answers and the Learner's own word", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes, as $x^2$ shows.", reply("right", asks(2, "Why are kernels normal?")));
  await app.says("No idea.", reply("dont_know"));
  const map = await withConcepts(app, "Cosets");
  await map.knows("Cosets");

  const { page } = await exported(app, app.project);

  const text = textOf(page);
  for (const said of [
    "Normal subgroup Learning",
    "what it says Passed",
    "Is N normal in G?",
    "Yes, as shows.",
    "why kernels are normal Asked, not passed",
    "Why are kernels normal?",
    "No idea.",
    "Cosets Mastered",
    "You said “I know this”, 1 Jan 2027",
  ]) expect(text).toContain(said);
  expect(page).toContain("<math");
  expect(page).not.toMatch(/(?:src|href)="(?!#)/);
});

test("nothing that the Learner, the model or a Source wrote can run as a script in the page", async () => {
  const app = await learnerWithQuestion();
  const attack = `<script>alert(1)</script> <img src=x onerror=alert(1)> [me](javascript:alert(1)) ![x](https://example.com/x.png) $\\href{javascript:alert(1)}{x}$`;
  await app.says(attack, reply("right", asks(2, attack)));
  await app.says("No.", reply("dont_know"));
  const concept = (await app.concept())._id;
  await app.learner.mutation(api.conceptEdits.rename, { concept, name: "</h2><script>alert(2)</script>" });
  await app.learner.mutation(api.conceptEdits.addPart, { concept, text: "<svg onload=alert(3)>" });

  const { page } = await exported(app, app.project, "</title><script>alert(4)</script>");

  expect(page).toContain("&lt;script&gt;alert(1)");
  expect(page).not.toMatch(/<(?:script|img|svg|iframe)|<[^>]+\s(?:on\w+|src)=|href="\s*javascript:/i);
  // If anything got through, the browser would still refuse it.
  expect(page).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">/);
});

test("the log and the Concept Map are whole, and name each other's IDs", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right"));
  const map = await withConcepts(app, "A", "B", "C", "D");
  await map.linked("A Taught");
  await map.merge("A", "B", { 0: 0 });
  await map.remove("C");
  await map.split("D", [1], "E");

  const { map: saved, log, page } = await exported(app, app.project);

  const ids = new Map(saved.concepts.map(({ _id, name }) => [_id, name]));
  expect([...ids.values()].toSorted()).toEqual(["A", "B", "C", "D", "E", "Normal subgroup"]);
  expect(saved.concepts.find(({ name }) => name === "B")).toMatchObject({ merged: { into: map.idOf("A") } });
  expect(saved.concepts.find(({ name }) => name === "C")).toMatchObject({ deleted: true });
  expect(saved.links).toMatchObject([{ concept: map.idOf("A"), prerequisite: { concept: map.idOf("Taught") } }]);
  expect(saved.sources).toMatchObject([{ name: "Judson" }]);
  expect(log.entries.map(({ concept, entry }) => [ids.get(concept), entry.type])).toEqual([
    ["Normal subgroup", "result"],
    ["Normal subgroup", "ending"],
    ["A", "edit"],
    ["C", "edit"],
    ["D", "edit"],
  ]);
  const text = textOf(page);
  expect(text).toContain("Merged into this: B.");
  expect(text).toMatch(/Deleted concepts .*C Not started/);
});

test("a merge that was undone leaves no trace of it on the page", async () => {
  const app = await learnerInThread();
  const map = await withConcepts(app, "A", "B");
  await map.split("A", [1], "Half");
  await map.undo("A");
  await map.merge("A", "B");
  await map.undo("A");

  const text = textOf((await exported(app, app.project)).page);
  expect(text).not.toContain("Merged into this");
  expect(text).not.toContain("Half");
});

test("a Citation of a Source that was removed keeps its place and its words", async () => {
  const app = await learnerWithQuestion();
  await app.says("Yes.", reply("right"));
  await app.says("Where?", reply("asks_fact", "", 'Here [p. 126 "its cosets agree"].'));
  await app.learner.mutation(api.sources.remove, { source: app.source });

  const { files, threads, page } = await exported(app, app.project);

  expect(files[threads[0]!]).toContain("- A source that you have removed, p. 126: “its cosets agree”");
  expect(textOf(page)).toContain("Normal subgroup");
});

test("a Review says that it is one, and shows nothing of what the app sent to begin it", async () => {
  const app = await learnerInThread();
  await app.learner.mutation(api.learnerModel.correct, { concept: (await app.concept())._id, says: "i_know_this" });
  vi.setSystemTime(new Date("2027-05-01T12:00Z"));
  app.willAnswer(reply("other", asks(1, "What of it?"), "Welcome back."));
  const thread = await app.learner.mutation(api.reviews.begin, { project: app.project, today: dayIn("UTC")(Date.now()) });
  app.thread = thread;
  await app.replyEnds();

  const { files, threads } = await exported(app, app.project);

  expect(threads).toHaveLength(2);
  expect(files[threads[1]!]).toMatch(/\n\nA review, started on 1 May 2027\.\n\n## Tutor\n\n> Welcome back\.\n$/);
});

test("a Project that was started from a goal has it, also without a Source", async () => {
  const app = await learnerInThread();
  const { learner, t } = app;
  app.willAnswer(["{}"]);
  const { project } = await learner.mutation(api.goals.start, { goal: "Why normal subgroups matter" });
  await t.run((ctx) =>
    ctx.db.insert("concepts", {
      owner: "learner", project, name: "Kernels", can: "Can explain kernels.", parts: [{ id: "k", text: "what they are" }],
      quotes: [], drafted: true, status: "not_started", estimate: 0.2,
    }),
  );

  const { page, map } = await exported(app, project);

  expect(textOf(page)).toMatch(/Why normal subgroups matter .*Kernels Not started/);
  expect(map).toMatchObject({ goal: "Why normal subgroups matter", sources: [], concepts: [{ name: "Kernels" }] });
});

test("the names of the files work on every system, and no two are the same", async () => {
  const app = await learnerInThread();
  const { learner, project } = app;
  const concept = (await app.concept())._id;
  const titles = ["What is a/b?", String.raw`what is A\B`, "CON", "..", "Ends in a dot. ", "é\u0301\u202Etxt", "群论 ".repeat(50), "a\tb\nc|<>*:\""];
  for (const title of titles) {
    const thread = await learner.mutation(api.threads.workOn, { concept });
    await learner.mutation(api.threads.rename, { thread, title });
  }

  const { name, threads } = await exported(app, project, 'Rings: "A/B"?');

  expect(name).toBe("Rings A B export 2027-01-01.zip");
  expect(threads).toHaveLength(titles.length + 1);
  expect(new Set(threads.map((one) => one.toLowerCase())).size).toBe(threads.length);
  for (const one of threads) {
    const file = one.slice("threads/".length);
    expect(file).toMatch(/^\d{3}[^<>:"/\\|?*\p{C}]*[^<>:"/\\|?*\p{C}. ]\.md$/u);
    expect(new TextEncoder().encode(file).length).toBeLessThan(255);
    expect(file).toBe(file.normalize("NFC"));
  }
});

test("it says what each file is, when it was made and that it can't be loaded back in, and has nothing else in it", async () => {
  const app = await learnerWithQuestion();
  const other = await app.t.run(async (ctx) => {
    const project = await ctx.db.insert("projects", { owner: "learner", name: "Secret" });
    await ctx.db.insert("threads", { owner: "learner", project, title: "Secret", lead: "tutor", usedAt: 0 });
    return project;
  });

  const { files } = await exported(app, app.project);

  expect(Object.keys(files).toSorted()).toEqual(["concept-map.json", "learner-model.html", "log.json", "read-me.txt", "threads/001 Normal Subgroups.md"]);
  const about = files["read-me.txt"]!;
  for (const name of ["threads", "learner-model.html", "concept-map.json", "log.json"]) expect(about).toContain(name);
  expect(about).toContain("1 Jan 2027");
  expect(about).toContain("can't be loaded back into the app");
  const all = Object.values(files).join("\n");
  expect(all).not.toContain("Secret");
  expect(all).not.toContain(other);
  // What the tutor was given of the book, and what it noted for itself.
  expect(all).not.toContain("Kernels are normal.");
  expect(all).not.toContain('"expects"');
});

test("what is done in another tab meanwhile breaks nothing", async () => {
  const app = await learnerWithQuestion();
  const { learner, project } = app;
  const map = await withConcepts(app, "A", "B");
  await map.knows("B");
  const thread = await learner.mutation(api.threads.workOn, { concept: map.idOf("A") });

  const { threads, map: saved, log, page } = await exported(app, project, "Algebra", {
    "messages:list": async () => {
      await learner.mutation(api.threads.remove, { thread });
      await map.split("A", [1], "New");
      await map.knows("New");
    },
    "learnerModel:get": () => map.merge("A", "B"),
  });

  expect(threads).toEqual(["threads/001 Normal Subgroups.md"]);
  const ids = new Set(saved.concepts.map(({ _id }) => _id));
  expect(log.entries.filter(({ concept }) => !ids.has(concept))).toEqual([]);
  expect(ids).toContain(map.idOf("New"));
  // B is a part of A by now, so it has no record of its own.
  expect(textOf(page)).toContain("Merged into this: B.");
  expect(page).not.toContain(`id="${map.idOf("B")}"`);
});

test("nobody else can export a Project", async () => {
  const app = await learnerInThread();
  const other = app.t.withIdentity({ subject: "other" });
  const { project } = app;
  const paginationOpts = { numItems: 10, cursor: null };
  for (const [by, reason] of [[other, "doesn't exist"], [app.t, "aren't signed in"]] as const) {
    await expect(by.query(api.exports.map, { project })).rejects.toThrow(reason);
    await expect(by.query(api.exports.threads, { project, paginationOpts })).rejects.toThrow(reason);
    await expect(by.query(api.exports.log, { project, paginationOpts })).rejects.toThrow(reason);
  }
});

test("more than one query can read is exported whole", async () => {
  const app = await learnerInThread({ transactionLimits: true });
  const { t, thread } = app;
  // 30 MB of what the model was sent, in one Thread.
  for (let from = 0; from < 300; from += 50) {
    await t.run(async (ctx) => {
      for (let n = from; n < from + 50; n++) {
        const role = n % 2 === 0 ? ("learner" as const) : ("tutor" as const);
        await ctx.db.insert("messages", { owner: "learner", thread, n, role, shown: `Message ${n}.`, sent: "x".repeat(100_000), status: "complete" });
      }
    });
  }

  const { files, threads } = await exported(app, app.project);

  const said = [...files[threads[0]!]!.matchAll(/> Message (\d+)\./g)].map(([, n]) => Number(n));
  expect(said).toEqual(Array.from({ length: 300 }, (_, n) => n));
});
