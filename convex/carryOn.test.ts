import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const owner = "learner";
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** An install whose data came out of a Backup: Convex has none of the appointments that the records speak of. */
async function restored() {
  vi.stubGlobal("fetch", vi.fn(fakeFetch(() => ["All of it."])));
  const t = convexTest(schema);
  const gone = await t.run(async (ctx) => {
    const id = await ctx.scheduler.runAfter(0, internal.jobs.startPages, {});
    await ctx.scheduler.cancel(id);
    return id;
  });
  const project = await t.run(({ db }) => db.insert("projects", { owner, name: "Algebra" }));
  const source = await t.run(async ({ db, storage }) => {
    const file = await storage.store(new Blob(["%PDF"]));
    return await db.insert("sources", { owner, project, name: "Judson", kind: "pdf", file, status: "ready" });
  });
  return { t, gone, project, source, learner: t.withIdentity({ subject: owner }) };
}

test("a reply that was being written shows as cut off, and is then written again", async () => {
  const { t, gone, project, learner } = await restored();
  const thread = await t.run(async ({ db }) => {
    const thread = await db.insert("threads", { owner, project, title: "Hi", lead: "learner", usedAt: 0 });
    await db.insert("messages", { owner, thread, n: 1, role: "learner", shown: "Hi", sent: "Hi", status: "complete" });
    const half = { n: 2, role: "tutor", shown: "All", sent: "All", status: "writing" } as const;
    await db.insert("messages", { owner, thread, ...half, writing: { attempt: 1, run: gone } });
    return thread;
  });
  const reply = async () => {
    const paginationOpts = { numItems: 1, cursor: null };
    const { shown, status } = (await learner.query(api.messages.list, { thread, paginationOpts })).page[0]!;
    return { shown, status };
  };

  await t.mutation(internal.carryOn.start);
  await seconds(1);
  expect(await reply()).toEqual({ shown: "All", status: "cut_off" });

  await seconds(15);
  expect(await reply()).toEqual({ shown: "All of it.", status: "complete" });
});

test("jobs that were running, put off or next go on", async () => {
  const { t, gone, project, source } = await restored();
  const add = (kind: "read_text" | "find_chapters", state: object) =>
    t.run(({ db }) => db.insert("jobs", { owner, project, source, task: { kind }, status: "waiting", attempts: 0, ...state }));
  const running = await add("read_text", { status: "running", attempts: 1, run: gone });
  const paused = await add("find_chapters", { status: "paused", attempts: 1, waitsFor: { message: "Claude is busy." } });
  const attempts = (id: Id<"jobs">) => t.run(async ({ db }) => (await db.get(id))!.attempts);

  await t.mutation(internal.carryOn.start);
  await seconds(5);

  expect(await attempts(running)).toBeGreaterThan(1);
  expect(await attempts(paused)).toBeGreaterThan(1);
});

test("a job that waits for the Learner's allowance still waits for it", async () => {
  const { t, project, source } = await restored();
  const waitsFor = { message: "Your allowance is used up.", until: Date.now() + 60_000 };
  const job = await t.run(({ db }) =>
    db.insert("jobs", { owner, project, source, task: { kind: "find_chapters" }, status: "paused", attempts: 1, waitsFor }),
  );
  const status = () => t.run(async ({ db }) => (await db.get(job))!.status);

  await t.mutation(internal.carryOn.start);
  await seconds(30);
  expect(await status()).toBe("paused");
  await seconds(40);
  expect(await status()).not.toBe("paused");
});

test("the deletion of a Project that was half done goes on to its end", async () => {
  const { t, project, source } = await restored();
  const kept = await t.run(({ db }) => db.insert("projects", { owner, name: "Topology" }));
  await t.run(async ({ db }) => {
    for (const one of [project, kept]) await db.insert("threads", { owner, project: one, title: "Hi", lead: "learner", usedAt: 0 });
    await db.insert("pages", { owner, source, n: 1, printed: "1", text: "A group.", status: "waiting" });
    await db.delete(project);
  });

  await t.mutation(internal.carryOn.start);
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const left = await t.run(async ({ db }) => ({
    threads: (await db.query("threads").collect()).map((thread) => thread.project),
    sources: await db.query("sources").collect(),
    pages: await db.query("pages").collect(),
  }));
  expect(left).toEqual({ threads: [kept], sources: [], pages: [] });
});

test("the deletion of a Thread that was half done goes on to its end, and nothing of it is written again", async () => {
  const { t, gone, project, learner } = await restored();
  const kept = await t.run(async ({ db }) => {
    const said = { owner, role: "learner", shown: "Hi", sent: "Hi", status: "complete" } as const;
    const threads = [];
    for (let i = 0; i < 4; i++) {
      const thread = await db.insert("threads", { owner, project, title: "Hi", lead: "learner", usedAt: 0 });
      await db.insert("messages", { ...said, thread, n: 1 });
      const half = { ...said, role: "tutor", status: "writing", writing: { attempt: 1, run: gone } } as const;
      if (i % 2 === 0) threads.push(thread);
      else {
        await db.insert("messages", { ...half, thread, n: 2 });
        await db.delete(thread);
      }
    }
    return threads;
  });
  expect(await learner.query(api.threads.list, { project })).toHaveLength(2);

  await t.mutation(internal.carryOn.start);
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const left = await t.run(({ db }) => db.query("messages").collect());
  expect(left.map(({ thread }) => thread)).toEqual(kept);
  expect(fetch).not.toHaveBeenCalled();
});

test("what runs already can save nothing more once all is halted, and is done again afterwards", async () => {
  const { t, project, source } = await restored();
  const job = await t.run(async (ctx) => {
    const run = await ctx.scheduler.runAfter(60_000, internal.jobs.startPages, {});
    const task = { kind: "find_chapters" as const };
    return await ctx.db.insert("jobs", { owner, project, source, task, status: "running", attempts: 1, run });
  });
  const reply = await t.run(async (ctx) => {
    const run = await ctx.scheduler.runAfter(60_000, internal.jobs.startPages, {});
    const thread = await ctx.db.insert("threads", { owner, project, title: "Hi", lead: "learner", usedAt: 0 });
    const message = { owner, thread, shown: "Hi", sent: "Hi" };
    await ctx.db.insert("messages", { ...message, n: 1, role: "learner", status: "complete" });
    return await ctx.db.insert("messages", { ...message, n: 2, role: "tutor", status: "writing", writing: { attempt: 2, run } });
  });

  // As a restore does, and that isn't the reply's fault.
  await t.action(internal.carryOn.halt);
  await t.action(internal.carryOn.halt);

  expect(await t.query(internal.jobs.goesOn, { job, attempt: 1 })).toBe(false);
  const late = { reply, attempt: 2, text: "Too late.", shown: "Too late.", citations: [] };
  expect(await t.mutation(internal.reply.save, late)).toBe(false);

  await t.mutation(internal.carryOn.start);
  await seconds(1);
  expect(await t.run(async ({ db }) => (await db.get(job))!.attempts)).toBe(2);
  await seconds(15);
  expect(await t.run(async ({ db }) => (await db.get(reply))!)).toMatchObject({ shown: "All of it.", status: "complete" });
});

test("nothing that was still to run does so once all is halted", async () => {
  const { t } = await restored();
  await t.run(async ({ scheduler }) => {
    for (let i = 0; i < 700; i++) await scheduler.runAfter(1000, internal.backups.setFailedAt, { failedAt: i });
  });

  await t.action(internal.carryOn.halt);
  await seconds(5);

  expect(await t.run(({ db }) => db.query("settings").collect())).toEqual([]);
});
