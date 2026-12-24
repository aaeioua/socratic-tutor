import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { FAKE_MODEL, fakeFetch, type Step } from "../tests/fakeModel";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest } from "./model";
import schema from "./schema";

afterEach(() => vi.unstubAllGlobals());

/** A signed-in Learner with a Project, and what the page lets them do in it. */
async function learnerWithProject(script: Step[] | ((request: ModelRequest) => Step[])) {
  vi.stubGlobal("fetch", fakeFetch(typeof script === "function" ? script : () => script));
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  // Without the Source that a Project starts from, which would be read meanwhile.
  const project = await t.run((ctx) =>
    ctx.db.insert("projects", { owner: "learner", name: "Algebra" }),
  );

  return {
    t,
    learner,
    project,
    start: (text: string) => learner.mutation(api.threads.start, { project, text }),
    send: (thread: Id<"threads">, text: string) =>
      learner.mutation(api.messages.send, { thread, text }),
    threads: () => learner.query(api.threads.list, { project }),
    /** The Thread as the page shows it, oldest message first. */
    async read(thread: Id<"threads">) {
      const paginationOpts = { numItems: 100, cursor: null };
      const { page } = await learner.query(api.messages.list, { thread, paginationOpts });
      return page.toReversed().map(({ _id, ...message }) => message);
    },
    async replyEnds() {
      await vi.waitFor(async () => {
        await t.finishInProgressScheduledFunctions();
        for (const { _id } of await this.threads()) {
          expect((await this.read(_id)).at(-1)?.status).not.toBe("writing");
        }
      }, 2000);
    },
  };
}

test("a message gets a reply, with the model that wrote it", async () => {
  const app = await learnerWithProject(["What do ", "you know already?"]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Teach me about groups", status: "complete" },
    { role: "tutor", shown: "What do you know already?", status: "complete", model: FAKE_MODEL },
  ]);
});

test("the text shows while the reply is still being written", async () => {
  const app = await learnerWithProject(["What do ", 300, "you know already?"]);

  const thread = await app.start("Teach me about groups");

  await vi.waitFor(async () => {
    expect((await app.read(thread)).at(-1)).toEqual({
      role: "tutor",
      shown: "What do ",
      status: "writing",
    });
  });
  await app.replyEnds();
  expect((await app.read(thread)).at(-1)?.shown).toBe("What do you know already?");
});

test("the tutor is given the Thread so far, and no other Thread", async () => {
  const app = await learnerWithProject(({ messages }) => [
    messages.map(({ role, text }) => `${role}: ${text}`).join(" | "),
  ]);
  await app.start("Rings");
  await app.replyEnds();
  const thread = await app.start("Groups");
  await app.replyEnds();

  await app.send(thread, "Go on");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)?.shown).toBe(
    "learner: Groups | tutor: learner: Groups | learner: Go on",
  );
});

test("a message that can't be answered waits, with the reason and when that changes", async () => {
  const problem = { message: "Claude's allowance is used up.", until: 1_800_000_000_000 };
  const app = await learnerWithProject([problem]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Teach me about groups", status: "waiting", problem },
  ]);
});

test("a waiting message isn't sent along with the next one", async () => {
  const app = await learnerWithProject(({ messages }) =>
    messages.at(-1)!.text === "First"
      ? [{ message: "Busy." }]
      : [messages.map(({ text }) => text).join(" | ")],
  );
  const thread = await app.start("First");
  await app.replyEnds();

  await app.send(thread, "Second");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)?.shown).toBe("Second");
});

test.each([
  ["breaks off", { breakOff: true as const }, "The reply broke off."],
  ["meets a problem", { message: "Claude is busy." }, "Claude is busy."],
])("a reply that %s keeps its text", async (_name, ending, message) => {
  const app = await learnerWithProject(["What do ", ending]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Teach me about groups", status: "complete" },
    { role: "tutor", shown: "What do ", status: "cut_off", problem: { message } },
  ]);
});

test("a reply that the model starts over keeps only the new text", async () => {
  const app = await learnerWithProject(["What do ", 100, { restart: true }, "Where do we start?"]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)).toMatchObject({
    shown: "Where do we start?",
    status: "complete",
  });
});

test("a message waits when the model can't be reached", async () => {
  const app = await learnerWithProject([{ refuse: true }]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect(await app.read(thread)).toMatchObject([
    { status: "waiting", problem: { message: "The reply broke off." } },
  ]);
});

test("a reply without any text counts as no reply", async () => {
  const app = await learnerWithProject([]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect(await app.read(thread)).toMatchObject([
    { status: "waiting", problem: { message: "The tutor's reply was empty." } },
  ]);
});

test("a second message is refused while a reply is being written", async () => {
  const app = await learnerWithProject(["What do ", 200, "you know already?"]);
  const thread = await app.start("Teach me about groups");

  await expect(app.send(thread, "Hello?")).rejects.toMatchObject({
    data: { code: "STILL_WRITING" },
  });

  await app.replyEnds();
  expect(await app.read(thread)).toHaveLength(2);
});

test("a Project holds several Threads, the last one used first", async () => {
  const app = await learnerWithProject(["Go on."]);
  const groups = await app.start("Groups");
  await app.replyEnds();
  const rings = await app.start("Rings");
  await app.replyEnds();
  expect(await app.threads()).toEqual([
    { _id: rings, title: "Rings" },
    { _id: groups, title: "Groups" },
  ]);

  await app.send(groups, "Back to groups");
  await app.replyEnds();

  expect((await app.threads()).map(({ title }) => title)).toEqual(["Groups", "Rings"]);
});

test("a Thread is named by the first line of its first message, cut if it is long", async () => {
  const app = await learnerWithProject(["Go on."]);

  await app.start("What is a normal subgroup, and why does it matter for quotient groups?\nThanks");
  await app.replyEnds();

  expect((await app.threads())[0]?.title).toBe(
    "What is a normal subgroup, and why does it matter for…",
  );
});

test.each([
  ["empty", " \n ", "MESSAGE_EMPTY"],
  ["too long", "a".repeat(20_001), "MESSAGE_TOO_LONG"],
])("a message that is %s is refused and starts nothing", async (_name, text, code) => {
  const app = await learnerWithProject(["Go on."]);

  await expect(app.start(text)).rejects.toMatchObject({ data: { code } });

  expect(await app.threads()).toEqual([]);
});

test("another owner can neither read nor write in a Project or Thread", async () => {
  const app = await learnerWithProject(["Go on."]);
  const thread = await app.start("Groups");
  await app.replyEnds();
  const other = app.t.withIdentity({ subject: "other" });
  const paginationOpts = { numItems: 100, cursor: null };

  const noProject = { data: { code: "NO_PROJECT" } };
  const noThread = { data: { code: "NO_THREAD" } };
  await expect(other.query(api.threads.list, { project: app.project })).rejects.toMatchObject(
    noProject,
  );
  await expect(
    other.mutation(api.threads.start, { project: app.project, text: "Hi" }),
  ).rejects.toMatchObject(noProject);
  await expect(other.query(api.messages.list, { thread, paginationOpts })).rejects.toMatchObject(
    noThread,
  );
  await expect(other.mutation(api.messages.send, { thread, text: "Hi" })).rejects.toMatchObject(
    noThread,
  );
});
