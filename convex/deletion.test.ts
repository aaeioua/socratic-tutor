// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { ConvexError } from "convex/values";
import { convexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, fakeFetch, judged } from "../tests/fakeModel";
import { makePdf, prose } from "../tests/pdf";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import schema from "./schema";

// Reading a PDF takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Test = TestConvex<typeof schema>;

const owner = "learner";
const as = (t: Test, subject = owner) => t.withIdentity({ subject });

// These belong to the whole install, or stay with the name of the Project.
const NOT_IN_A_PROJECT = new Set(["settings", "version", "unsentPhotos", "modelTests", "costs", "spending"]);
const TABLES = (Object.keys(schema.tables) as TableNames[]).filter((table) => !NOT_IN_A_PROJECT.has(table));

/** A Project with something in every table, and what it was made of. */
async function fill(ctx: MutationCtx, name: string) {
  const { db } = ctx;
  const project = await db.insert("projects", { owner, name });
  const file = await ctx.storage.store(new Blob([`%PDF ${name}`]));
  const source = await db.insert("sources", { owner, project, name, kind: "pdf", file, status: "ready", pageCount: 1 });
  const numbered = { n: 0, title: name, kind: "chapter", firstPage: 1, lastPage: 1, first: "1", last: "1" } as const;
  const chapter = await db.insert("chapters", { owner, source, ...numbered, conceptsFound: true });
  await db.insert("pages", { owner, source, n: 1, printed: "1", text: "A group.", status: "read" });
  await db.insert("positions", { owner, source, page: 1, items: [] });
  const page = await ctx.storage.store(new Blob([`<p>${name}`]));
  await db.insert("bookPages", { owner, source, first: 1, last: 1, file: page, outline: [] });
  await db.insert("passages", { owner, project, source, page: 1, n: 0, text: "A group." });
  await db.insert("jobs", { owner, project, source, task: { kind: "find_chapters" }, status: "done", attempts: 1 });
  const parts = [{ id: `${name}, part`, text: "what it is" }];
  const known = { can: "Can say it.", parts, taughtFrom: source, estimate: 0.2 };
  const concept = await db.insert("concepts", { owner, project, name, ...known, quotes: [], status: "learning" });
  const link = { prerequisite: { chapter, section: "1", idea: "A set." }, reason: "", quote: "", addedBy: "app" } as const;
  await db.insert("links", { owner, project, concept, ...link });
  const thread = await db.insert("threads", { owner, project, title: name, lead: "learner", concept, usedAt: 0 });
  const said = { owner, thread, shown: "Hi", sent: "Hi", status: "complete" } as const;
  await db.insert("messages", { ...said, n: 1, role: "learner" });
  const message = await db.insert("messages", { ...said, n: 2, role: "tutor" });
  await db.insert("restarts", { owner, thread, from: 1, text: "", wrote: [], questions: [] });
  const answered = { question: "What is it?", answer: "A set.", kind: "wrong", outcome: "miss", model: "fake-1", message } as const;
  await db.insert("log", { owner, project, concept, at: 0, entry: { type: "result", part: parts[0]!.id, questionId: "q", answerFrom: [message], ...answered } });
  const flagged = { reasons: [], reply: { shown: "Hi", sent: "Hi" }, turnsBefore: [], request: { system: "", messages: [] } };
  await db.insert("flaggedReplies", { owner, project, message, ...flagged });
  return { project, source, chapter, concept, thread, message };
}

/** Everything that is saved, by table, with the files. */
const everything = (t: Test) =>
  t.run(async ({ db }) => {
    const rows = await Promise.all(TABLES.map(async (table) => [table, await db.query(table).collect()] as const));
    const all: Record<string, object[]> = Object.fromEntries(rows);
    all.files = await db.system.query("_storage").collect();
    return all;
  });

const remove = (t: Test, project: Id<"projects">) => as(t).mutation(api.projects.remove, { project });
const settle = (t: Test) => t.finishAllScheduledFunctions(vi.runAllTimers);

test("deleting a Project leaves nothing of it in any table, and another one as it was", async () => {
  const t = convexTest(schema);
  await t.run((ctx) => fill(ctx, "Topology"));
  const before = await everything(t);
  const { project } = await t.run((ctx) => fill(ctx, "Algebra"));
  // Or a table that nobody thought of would pass.
  const twice = Object.entries(before).map(([table, rows]) => [table, rows.length * 2]);
  expect(twice.filter(([, count]) => count === 0)).toEqual([]);
  expect(Object.entries(await everything(t)).map(([table, rows]) => [table, rows.length])).toEqual(twice);

  await remove(t, project);
  await settle(t);

  expect(await everything(t)).toEqual(before);
});

test("nothing of a deleted Project can be opened or changed, however far its deletion has got", async () => {
  const t = convexTest(schema);
  const { project, source, chapter, concept, thread, message } = await t.run((ctx) => fill(ctx, "Algebra"));
  const learner = as(t);
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
  const paginationOpts = { numItems: 10, cursor: null };
  const uses = {
    concepts: () => learner.query(api.concepts.list, { project }),
    sources: () => learner.query(api.sources.list, { project }),
    threads: () => learner.query(api.threads.list, { project }),
    thread: () => learner.query(api.threads.get, { thread }),
    messages: () => learner.query(api.messages.list, { thread, paginationOpts }),
    file: () => learner.query(api.sources.fileUrl, { source }),
    chapters: () => learner.query(api.chapters.list, { source }),
    concept: () => learner.query(api.learnerModel.get, { concept }),
    flagged: () => learner.query(api.flags.exported, { reply: message }),
    start: () => learner.mutation(api.chapters.start, { chapter }),
    begin: () => learner.mutation(api.threads.start, { project, text: "Hi" }),
    send: () => learner.mutation(api.messages.send, { thread, text: "Hi" }),
    work: () => learner.mutation(api.threads.workOn, { concept }),
    add: () => learner.mutation(api.sources.add, { project, file, fileName: "More.pdf" }),
    rename: () => learner.mutation(api.projects.rename, { project, name: "Algebra" }),
    remove: () => learner.mutation(api.projects.remove, { project }),
  };
  /** Those that aren't refused, also if they crash over something that is half gone. */
  const stillWork = async () => {
    const works = [];
    for (const [name, attempt] of Object.entries(uses)) {
      const code: unknown = await attempt().then(
        () => "none",
        (error: unknown) => (error instanceof ConvexError ? (error.data as { code: string }).code : error),
      );
      if (typeof code !== "string" || !code.startsWith("NO_")) works.push([name, code]);
    }
    return works;
  };

  await remove(t, project);

  expect(await learner.query(api.projects.list, {})).toEqual([]);
  expect(await stillWork()).toEqual([]);
  while (vi.getTimerCount() > 0) {
    await vi.advanceTimersToNextTimerAsync();
    expect(await stillWork()).toEqual([]);
  }
});

test("another owner can't delete a Project", async () => {
  const t = convexTest(schema);
  const { project } = await t.run((ctx) => fill(ctx, "Algebra"));
  const before = await everything(t);

  const theirs = as(t, "other").mutation(api.projects.remove, { project });

  await expect(theirs).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
  await settle(t);
  expect(await everything(t)).toEqual(before);
});

test("what waits to be done for a deleted Project is never begun", async () => {
  const t = convexTest(schema);
  const { project, source } = await t.run((ctx) => fill(ctx, "Algebra"));
  const task = { kind: "read_text" } as const;
  await t.run((ctx) => ctx.db.insert("jobs", { owner, project, source, task, status: "waiting", attempts: 0 }));
  await remove(t, project);

  // This gives the oldest job its turn before the deletion has come to it.
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["Not a PDF"])));
  const other = await as(t).mutation(api.projects.create, { file, fileName: "Topology.pdf" });

  const { jobs } = await everything(t);
  expect(jobs!.filter((job) => "status" in job && job.status === "running")).toEqual([]);
  await settle(t);
  expect(await as(t).query(api.sources.list, { project: other.project })).toMatchObject([{ status: "failed" }]);
});

test("the Learner is told how much a Project holds, and nobody else is", async () => {
  const t = convexTest({ schema, transactionLimits: true });
  await t.run((ctx) => fill(ctx, "Topology"));
  const { project, concept } = await t.run((ctx) => fill(ctx, "Algebra"));
  const contents = (subject = owner) => as(t, subject).action(api.projects.contents, { project });
  expect(await contents()).toEqual({ threads: 1, sources: 1, concepts: 1, results: 1 });

  const long = "x".repeat(900_000);
  const answered = { question: "What is it?", answer: long, kind: "wrong", outcome: "miss", model: "fake-1" } as const;
  for (let at = 1; at <= 25; at++) {
    await t.run(async ({ db }) => {
      await db.insert("log", { owner, project, concept, at, entry: { type: "result", part: "a", questionId: "q", answerFrom: [], ...answered } });
      await db.insert("log", { owner, project, concept, at, entry: { type: "correction", says: "i_know_this", parts: [] } });
    });
  }

  expect(await contents()).toEqual({ threads: 1, sources: 1, concepts: 1, results: 26 });
  await expect(contents("other")).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
});

test("a large Project is deleted within the limits of Convex", async () => {
  // It then refuses what Convex would.
  const t = convexTest({ schema, transactionLimits: true });
  const { project, source, thread } = await t.run((ctx) => fill(ctx, "Algebra"));
  // More than one function may read, by size and by number.
  const long = "x".repeat(900_000);
  for (let n = 0; n < 40; n++) {
    await t.run(async ({ db }) => {
      const items = [{ text: long, x: 0, y: 0, width: 1, height: 1 }];
      await db.insert("positions", { owner, source, page: n, items });
      await db.insert("messages", { owner, thread, n, role: "learner", shown: "Hi", sent: long, status: "complete" });
    });
  }
  for (let page = 0; page < 5; page++) {
    await t.run(async ({ db }) => {
      const task = { kind: "find_chapters" } as const;
      for (let n = 0; n < 400; n++) {
        await db.insert("passages", { owner, project, source, page, n, text: "A group." });
        await db.insert("jobs", { owner, project, source, task, status: "done", attempts: 1 });
      }
    });
  }

  await remove(t, project);
  await settle(t);

  const left = Object.entries(await everything(t)).filter(([, rows]) => rows.length > 0);
  expect(left).toEqual([]);
});

test("a reply being written is stopped, and nothing more of it is saved", async () => {
  const app = await learnerInThread();
  app.willAnswer(["Let's ", 5000, "begin.", 60_000, "The end."]);
  await app.send("Hi");
  await seconds(1);
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Let's ", status: "writing" });
  const { signal } = vi.mocked(fetch).mock.lastCall![1]!;

  await app.learner.mutation(api.projects.remove, { project: app.project });
  await seconds(1);

  expect(signal!.aborted).toBe(true);
  await seconds(120);
  const left = Object.entries(await everything(app.t)).filter(([, rows]) => rows.length > 0);
  expect(left).toEqual([]);
});

test("work for a deleted Project ends, and what waited behind it goes on", async () => {
  const requests: { text: string; signal: AbortSignal }[] = [];
  // The model never gets done with the Chapters of the deleted Project.
  const answer = fakeFetch(({ messages }) => (messages[0]!.text.includes("Deleted") ? [3_600_000] : ['{"entries": []}']));
  const recorded: typeof fetch = (url, init) => {
    requests.push({ text: init!.body as string, signal: init!.signal! });
    return answer(url, init);
  };
  vi.stubGlobal("fetch", recorded);
  const t = convexTest(schema);
  const pdf = async (word: string) => ({
    file: await t.run((ctx) => ctx.storage.store(new Blob([makePdf([prose([word, "text", "on", "a", "page."])])]))),
    fileName: `${word}.pdf`,
  });
  const until = async (isSo: () => boolean | Promise<boolean>) => {
    for (let waited = 0; !(await isSo()); waited++) {
      if (waited === 2000) throw new Error("It didn't happen.");
      await vi.advanceTimersByTimeAsync(100);
      await new Promise((resolve) => void realTimeout(resolve, 1));
    }
  };
  const { project } = await as(t).mutation(api.projects.create, await pdf("Deleted"));
  await as(t).mutation(api.sources.add, { project, ...(await pdf("Deleted too")) });
  const other = await as(t).mutation(api.projects.create, await pdf("Kept"));
  const stateOfOther = async () => (await as(t).query(api.chapters.list, { source: other.source })).state;
  await until(async () => requests.length === 1 && (await as(t).query(api.sources.list, { project: other.project }))[0]!.status === "ready");
  expect(await stateOfOther()).toBe("finding");

  await remove(t, project);
  await until(async () => (await stateOfOther()) === "found");

  await until(() => requests[0]!.signal.aborted);
  // Neither its other Source nor a second try has reached the model.
  expect(requests.map(({ text }) => text.includes("Deleted"))).toEqual([true, false]);
  await settle(t);
  const { sources, jobs, files } = await everything(t);
  expect(sources).toMatchObject([{ project: other.project }]);
  expect(new Set(jobs!.map((job) => "project" in job && job.project))).toEqual(new Set([other.project]));
  expect(files).toHaveLength(1);
});

const removeThread = (t: Test, thread: Id<"threads">, subject = owner) => as(t, subject).mutation(api.threads.remove, { thread });

test("deleting a Thread keeps its results, and nothing but the log still refers to it", async () => {
  const app = await learnerWithQuestion();
  await app.says("All of G.", [judged("wrong"), "Not so. Which are?", asks(1, "Which are?")]);
  await app.learner.mutation(api.flags.flag, { reply: (await app.read()).at(-1)!._id, reason: "not_helpful" });
  await app.t.run(({ db }) => db.insert("restarts", { owner, thread: app.thread, from: 1, text: "", wrote: [], questions: [] }));
  const { _id: concept } = await app.concept();
  const learned = async () => ({
    details: await app.learner.query(api.learnerModel.get, { concept }),
    map: await app.learner.query(api.concepts.list, { project: app.project }),
  });
  const before = await learned();
  expect(before.details.parts[0]!.results).toMatchObject([{ answer: "All of G.", outcome: "miss" }]);
  const ids: string[] = [app.thread, ...(await app.read()).map(({ _id }) => _id)];
  const referring = async () =>
    Object.entries(await everything(app.t)).flatMap(([table, rows]) =>
      rows.some((row) => ids.some((id) => JSON.stringify(row).includes(id))) ? [table] : [],
    );
  // Or a table that nobody thought of would pass.
  expect(new Set(await referring())).toEqual(new Set(["threads", "messages", "restarts", "log", "flaggedReplies"]));
  const other = await app.t.run((ctx) => fill(ctx, "Topology"));

  await removeThread(app.t, app.thread);
  await settle(app.t);

  expect(await referring()).toEqual(["log"]);
  expect(await learned()).toEqual(before);
  const { threads, messages, restarts, flaggedReplies } = await everything(app.t);
  expect(threads).toMatchObject([{ _id: other.thread }]);
  expect([messages, restarts, flaggedReplies].map((rows) => rows!.length)).toEqual([2, 1, 1]);
});

test("nothing of a deleted Thread can be opened or changed, however far its deletion has got", async () => {
  const t = convexTest(schema);
  const { project, concept, thread, message } = await t.run((ctx) => fill(ctx, "Algebra"));
  const learner = as(t);
  const paginationOpts = { numItems: 10, cursor: null };
  const uses = [
    () => learner.query(api.threads.get, { thread }),
    () => learner.query(api.concepts.progress, { thread }),
    () => learner.query(api.messages.list, { thread, paginationOpts }),
    () => learner.query(api.flags.exported, { reply: message }),
    () => learner.action(api.flags.inThread, { thread }),
    () => learner.mutation(api.messages.send, { thread, text: "Hi" }),
    () => learner.mutation(api.flags.flag, { reply: message, reason: "not_helpful" }),
    () => learner.mutation(api.threads.workOn, { concept, thread }),
    () => learner.mutation(api.threads.rename, { thread, title: "Algebra" }),
    () => removeThread(t, thread),
  ];
  const areRefused = async () => {
    for (const attempt of uses) {
      await expect(attempt()).rejects.toMatchObject({ data: { code: expect.stringMatching(/^NO_(THREAD|MESSAGE)$/) as string } });
    }
    expect(await learner.query(api.threads.list, { project })).toEqual([]);
  };

  await removeThread(t, thread);

  await areRefused();
  while (vi.getTimerCount() > 0) {
    await vi.advanceTimersToNextTimerAsync();
    await areRefused();
  }
});

test("another owner can't delete a Thread", async () => {
  const t = convexTest(schema);
  const { thread } = await t.run((ctx) => fill(ctx, "Algebra"));
  const before = await everything(t);

  await expect(removeThread(t, thread, "other")).rejects.toMatchObject({ data: { code: "NO_THREAD" } });

  await settle(t);
  expect(await everything(t)).toEqual(before);
});

test("a long Thread is deleted within the limits of Convex", async () => {
  const t = convexTest({ schema, transactionLimits: true });
  const { project, thread } = await t.run((ctx) => fill(ctx, "Algebra"));
  // More than one function may read, by size and by number.
  const long = "x".repeat(900_000);
  const said = { owner, thread, role: "tutor", shown: "Hi", status: "complete" } as const;
  for (let n = 3; n < 23; n++) {
    await t.run(async ({ db }) => {
      const message = await db.insert("messages", { ...said, n, sent: long });
      const copy = { reply: { shown: "Hi", sent: long }, turnsBefore: [], request: { system: "", messages: [] } };
      await db.insert("flaggedReplies", { owner, project, message, reasons: ["not_helpful"], ...copy });
    });
  }
  await t.run(async ({ db }) => {
    for (let n = 23; n < 1223; n++) await db.insert("messages", { ...said, n, sent: "Hi" });
  });
  expect(await as(t).action(api.flags.inThread, { thread })).toHaveLength(21);

  await removeThread(t, thread);
  await settle(t);

  const { messages, restarts, flaggedReplies } = await everything(t);
  expect([messages, restarts, flaggedReplies]).toEqual([[], [], []]);
});

test("a reply being written in a deleted Thread is stopped, and logs nothing", async () => {
  const app = await learnerWithQuestion();
  app.willAnswer([judged("wrong"), "Not ", 5000, "so.", 5000, asks(1, "Which are?")]);
  await app.send("All of G.");
  await seconds(1);
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Not ", status: "writing" });
  const { signal } = vi.mocked(fetch).mock.lastCall![1]!;

  await removeThread(app.t, app.thread);
  await seconds(1);

  expect(signal!.aborted).toBe(true);
  await seconds(120);
  expect(await app.log()).toEqual([]);
  expect((await everything(app.t)).messages).toEqual([]);
});

test("a reply is over as soon as its Thread is gone, also before its messages are", async () => {
  const app = await learnerWithQuestion();
  app.willAnswer([judged("wrong"), "Not ", 300, "so.", asks(1, "Which are?")]);
  await app.send("All of G.");
  await seconds(0.2);

  // The first step of the deletion, with the others still to come.
  await app.t.run(({ db }) => db.delete(app.thread));
  await seconds(30);

  expect(await app.log()).toEqual([]);
  expect((await everything(app.t)).messages!.at(-1)).toMatchObject({ shown: "Not ", status: "writing" });
});
