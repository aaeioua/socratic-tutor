import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FAKE_MODEL, fakeFetch } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelMessage, ModelRequest } from "./model";
import { visibleIn } from "./replyFormat";
import schema from "./schema";

// A crash is noticed and made good over many seconds, which the tests skip.
beforeEach(() => {
  vi.useFakeTimers();
  // Why a reply broke off goes to the log.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** What was said, without all that the app and the tutor add for each other. */
const said = ({ role, text }: ModelMessage) =>
  role === "learner" ? /<learner>\n(.*?)\n<\/learner>/s.exec(text)![1]! : visibleIn(text);

/** A signed-in Learner with a Project, and what the page lets them do in it. */
async function learnerWithProject(script: Step[] | ((request: ModelRequest) => Step[])) {
  vi.stubGlobal("fetch", vi.fn(fakeFetch(typeof script === "function" ? script : () => script)));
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
    stop: (thread: Id<"threads">) => learner.mutation(api.messages.stop, { thread }),
    /** Presses the button on the latest message of a side. */
    async sendAgain(thread: Id<"threads">, text: string) {
      const message = await this.latest(thread, "learner");
      await learner.mutation(api.messages.sendAgain, { message, text });
    },
    async writeAgain(thread: Id<"threads">) {
      const reply = await this.latest(thread, "tutor");
      await learner.mutation(api.messages.writeAgain, { reply });
    },
    async latest(thread: Id<"threads">, role: "learner" | "tutor") {
      const paginationOpts = { numItems: 100, cursor: null };
      const { page } = await learner.query(api.messages.list, { thread, paginationOpts });
      return page.find((message) => message.role === role)!._id;
    },
    threads: () => learner.query(api.threads.list, { project }),
    /** The Thread as the page shows it, oldest message first. */
    async read(thread: Id<"threads">) {
      const paginationOpts = { numItems: 100, cursor: null };
      const { page } = await learner.query(api.messages.list, { thread, paginationOpts });
      return page.toReversed().map(({ _id, lead: _lead, canEdit: _canEdit, ...message }) => message);
    },
    async replyEnds() {
      for (let waited = 0; waited < 60; waited += 0.2) {
        await seconds(0.2);
        const threads = await Promise.all((await this.threads()).map(({ _id }) => this.read(_id)));
        const last = threads.map((messages) => messages.at(-1));
        if (last.every((message) => message?.status !== "writing" && !message?.startsAgain)) return;
      }
      throw new Error("The reply didn't end within a minute.");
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

test("a reply is answered as usual when the allowance is nearly used up", async () => {
  const app = await learnerWithProject(["Go on.", { model: FAKE_MODEL, nearLimit: { message: "Nearly used up." } }]);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)).toMatchObject({ shown: "Go on.", status: "complete" });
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
    messages.map((message) => `${message.role}: ${said(message)}`).join(" | "),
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

test.each([
  ["signed out", { message: "The app isn't signed in. Run:", command: "podman compose exec" }],
  ["out of allowance", { message: "The allowance is used up.", until: 1_800_000_000_000 }],
])("a message waits when %s, with the reason, and isn't sent by itself", async (_name, problem) => {
  const app = await learnerWithProject([problem]);

  const thread = await app.start("Teach me about groups");
  await seconds(0.5);
  await seconds(60);

  expect(fetch).toHaveBeenCalledTimes(1);

  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Teach me about groups", status: "waiting", problem },
  ]);
});

test("a waiting message isn't sent along with the next one", async () => {
  const app = await learnerWithProject(({ messages }) =>
    said(messages.at(-1)!) === "First"
      ? [{ message: "Busy." }]
      : [messages.map(said).join(" | ")],
  );
  const thread = await app.start("First");
  await app.replyEnds();

  await app.send(thread, "Second");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)?.shown).toBe("Second");
});

test("a reply that meets a problem keeps its text, and is written again when asked", async () => {
  const problem = { message: "Claude's allowance is used up.", until: 1_800_000_000_000 };
  const scripts: Step[][] = [["What do ", problem], ["Where do we start?"]];
  const app = await learnerWithProject(() => scripts.shift()!);

  const thread = await app.start("Teach me about groups");
  await app.replyEnds();
  await seconds(60);

  const message = { role: "learner", shown: "Teach me about groups", status: "complete" };
  expect(await app.read(thread)).toEqual([
    message,
    { role: "tutor", shown: "What do ", status: "cut_off", problem },
  ]);

  await app.writeAgain(thread);
  await app.replyEnds();

  expect(await app.read(thread)).toEqual([
    message,
    { role: "tutor", shown: "Where do we start?", status: "complete", model: FAKE_MODEL },
  ]);
});

test("only the last reply can be written again, and only if it was cut off", async () => {
  const scripts: Step[][] = [["Half ", { message: "Busy." }], ["Whole."]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("First");
  await app.replyEnds();
  const cutOff = await app.latest(thread, "tutor");
  await app.send(thread, "Second");
  await app.replyEnds();

  const refused = { data: { code: "NOT_CUT_OFF" } };
  await expect(app.writeAgain(thread)).rejects.toMatchObject(refused);
  await expect(
    app.learner.mutation(api.messages.writeAgain, { reply: cutOff }),
  ).rejects.toMatchObject(refused);
});

test("a stopped reply keeps its text, and the Thread goes on", async () => {
  const app = await learnerWithProject(({ messages }) =>
    messages.length === 1
      ? ["What do ", 1000, "you know already?"]
      : [messages.map(said).join(" | ")],
  );
  const thread = await app.start("Groups");
  await seconds(0.5);

  await app.stop(thread);

  const stopped = [
    { role: "learner", shown: "Groups", status: "complete" },
    { role: "tutor", shown: "What do ", status: "stopped", model: "fake-1" },
  ];
  expect(await app.read(thread)).toEqual(stopped);
  await seconds(30);
  expect(await app.read(thread)).toEqual(stopped);

  await app.send(thread, "Go on");
  await app.replyEnds();
  expect((await app.read(thread)).at(-1)?.shown).toBe("Groups | What do  | Go on");
});

test("stopping a reply also stops the model", async () => {
  const app = await learnerWithProject(["What do ", 20_000, "you know already?"]);
  const thread = await app.start("Groups");
  await seconds(0.5);
  const { signal } = vi.mocked(fetch).mock.calls[0]![1]!;
  expect(signal!.aborted).toBe(false);

  await app.stop(thread);
  await seconds(1);

  expect(signal!.aborted).toBe(true);
});

test("a message whose reply was stopped before its first word waits", async () => {
  const app = await learnerWithProject([1000, "What do you know already?"]);
  const thread = await app.start("Groups");
  await seconds(0.5);

  await app.stop(thread);
  await seconds(30);

  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Groups", status: "waiting" },
  ]);
});

test("stopping changes nothing once the reply is finished", async () => {
  const app = await learnerWithProject(["What do you know already?"]);
  const thread = await app.start("Groups");
  await app.replyEnds();
  const before = await app.read(thread);

  await app.stop(thread);

  expect(await app.read(thread)).toEqual(before);
});

/** Stops the action that is writing a reply, as when Convex goes down. */
async function cutShort({ t }: Awaited<ReturnType<typeof learnerWithProject>>) {
  await t.run(async (ctx) => {
    for (const { _id, name, state } of await ctx.db.system.query("_scheduled_functions").collect()) {
      if (name.startsWith("reply") && name.endsWith("write") && state.kind === "pending") {
        await ctx.scheduler.cancel(_id);
      }
    }
  });
}

test("a reply cut off by a crash of the app shows as such, and a new one replaces it", async () => {
  const scripts: Step[][] = [["What do ", { breakOff: true }], [100, "Where do ", 500, "we start?"]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("Groups");
  await seconds(0.5);

  const last = async () => (await app.read(thread)).at(-1);
  const cutOff = { role: "tutor", shown: "What do ", status: "cut_off", startsAgain: true };
  expect(await last()).toEqual(cutOff);
  await expect(app.send(thread, "Hello?")).rejects.toMatchObject({
    data: { code: "STILL_WRITING" },
  });
  await seconds(7);
  expect(await last()).toEqual(cutOff);

  await seconds(1);
  expect(await last()).toEqual({ role: "tutor", shown: "Where do ", status: "writing" });
  await app.replyEnds();
  expect(await app.read(thread)).toEqual([
    { role: "learner", shown: "Groups", status: "complete" },
    { role: "tutor", shown: "Where do we start?", status: "complete", model: FAKE_MODEL },
  ]);
});

test("a reply that a crash of Convex cut short is written again", async () => {
  const app = await learnerWithProject(["What do you know already?"]);
  const thread = await app.start("Groups");
  await cutShort(app);

  await seconds(3);
  expect((await app.read(thread)).at(-1)).toMatchObject({ status: "cut_off", startsAgain: true });

  await app.replyEnds();
  expect((await app.read(thread)).at(-1)).toMatchObject({
    shown: "What do you know already?",
    status: "complete",
  });
});

test("a slow reply isn't mistaken for one that was cut short", async () => {
  const app = await learnerWithProject([60_000, "What do ", 60_000, "you know already?"]);
  const thread = await app.start("Groups");
  await seconds(125);

  expect((await app.read(thread)).at(-1)?.shown).toBe("What do you know already?");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a reply that is cut off every time is given up after three tries", async () => {
  const app = await learnerWithProject(["What do ", { breakOff: true }]);

  const thread = await app.start("Groups");
  await app.replyEnds();
  await seconds(60);

  expect(fetch).toHaveBeenCalledTimes(3);
  expect((await app.read(thread)).at(-1)).toEqual({
    role: "tutor",
    shown: "What do ",
    status: "cut_off",
    problem: { message: "The reply broke off 3 times." },
  });
});

test("the partial text stays until a new reply has text of its own", async () => {
  const scripts: Step[][] = [["What do ", { breakOff: true }], [5000, "Where do we start?"]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("Groups");
  await seconds(10);
  expect(fetch).toHaveBeenCalledTimes(2);

  expect((await app.read(thread)).at(-1)).toEqual({
    role: "tutor",
    shown: "What do ",
    status: "cut_off",
    startsAgain: true,
  });
  await app.replyEnds();
  expect((await app.read(thread)).at(-1)?.shown).toBe("Where do we start?");
});

test("the partial text stays when the app doesn't come back in time", async () => {
  const scripts: Step[][] = [["What do ", { breakOff: true }], [{ refuse: true }], [{ refuse: true }]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("Groups");
  await app.replyEnds();

  expect((await app.read(thread)).at(-1)).toMatchObject({
    shown: "What do ",
    status: "cut_off",
    problem: { message: "The reply broke off 3 times." },
  });
});

test("the partial text stays when it is stopped before the new reply's first word", async () => {
  const scripts: Step[][] = [["What do ", { breakOff: true }], [5000, "Where do we start?"]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("Groups");
  await seconds(10);

  await app.stop(thread);
  await seconds(30);

  expect((await app.read(thread)).at(-1)).toMatchObject({ shown: "What do ", status: "stopped" });
});

test("the partial text stays when writing it again meets the same problem", async () => {
  const problem = { message: "The allowance is used up." };
  const scripts: Step[][] = [["What do ", problem], [problem]];
  const app = await learnerWithProject(() => scripts.shift()!);
  const thread = await app.start("Groups");
  await app.replyEnds();

  await app.writeAgain(thread);
  await app.replyEnds();

  expect(fetch).toHaveBeenCalledTimes(2);
  expect((await app.read(thread)).at(-1)).toMatchObject({
    shown: "What do ",
    status: "cut_off",
    problem,
  });
});

test("a cut-off reply that is stopped isn't written again", async () => {
  const app = await learnerWithProject(["What do ", { breakOff: true }]);
  const thread = await app.start("Groups");
  await seconds(1);

  await app.stop(thread);
  await seconds(60);

  expect((await app.read(thread)).at(-1)).toEqual({
    role: "tutor",
    shown: "What do ",
    status: "stopped",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a reply that never ends is given up, and isn't tried again", async () => {
  const app = await learnerWithProject(["What do ", 10 * 60_000, "you know already?"]);
  const thread = await app.start("Groups");

  await seconds(6 * 60);

  expect((await app.read(thread)).at(-1)).toMatchObject({
    status: "cut_off",
    problem: { message: "The reply took too long." },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a waiting message can be edited, and is answered at the end of the Thread", async () => {
  const app = await learnerWithProject(({ messages }) =>
    said(messages.at(-1)!) === "Frist"
      ? [{ message: "Busy." }]
      : [messages.map(said).join(" | ")],
  );
  const thread = await app.start("Frist");
  await app.replyEnds();
  const message = await app.latest(thread, "learner");
  await app.send(thread, "Second");
  await app.replyEnds();

  await app.learner.mutation(api.messages.sendAgain, { message, text: " First " });
  await app.replyEnds();

  expect((await app.read(thread)).map(({ shown, status }) => [shown, status])).toEqual([
    ["Second", "complete"],
    ["Second", "complete"],
    ["First", "complete"],
    ["Second | Second | First", "complete"],
  ]);
});

test("a message is sent again only while it waits, and not during another reply", async () => {
  const app = await learnerWithProject(({ messages }) =>
    said(messages.at(-1)!) === "First" ? [{ message: "Busy." }] : ["Go ", 1000, "on."],
  );
  const thread = await app.start("First");
  await app.replyEnds();
  const waiting = await app.latest(thread, "learner");
  await expect(app.sendAgain(thread, " ")).rejects.toMatchObject({
    data: { code: "MESSAGE_EMPTY" },
  });
  await app.send(thread, "Second");

  await expect(
    app.learner.mutation(api.messages.sendAgain, { message: waiting, text: "First" }),
  ).rejects.toMatchObject({ data: { code: "STILL_WRITING" } });
  await app.replyEnds();
  await expect(app.sendAgain(thread, "Second")).rejects.toMatchObject({
    data: { code: "NOT_WAITING" },
  });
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
    { status: "waiting", problem: { message: "The reply broke off 3 times." } },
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

test("a Thread gets a new name, and keeps its place in the list", async () => {
  const app = await learnerWithProject(["Go on."]);
  const groups = await app.start("Groups");
  await app.replyEnds();
  await app.start("Rings");
  await app.replyEnds();
  const rename = (title: string, by = app.learner) => by.mutation(api.threads.rename, { thread: groups, title });
  const titles = async () => (await app.threads()).map(({ title }) => title);

  await rename("  Group theory ");
  expect(await titles()).toEqual(["Rings", "Group theory"]);

  await expect(rename(" \n ")).rejects.toMatchObject({ data: { code: "NAME_EMPTY", message: "A thread needs a name." } });
  await expect(rename("a".repeat(201))).rejects.toMatchObject({ data: { code: "NAME_TOO_LONG" } });
  const other = app.t.withIdentity({ subject: "other" });
  await expect(rename("Mine", other)).rejects.toMatchObject({ data: { code: "NO_THREAD" } });
  expect(await titles()).toEqual(["Rings", "Group theory"]);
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
  await expect(other.mutation(api.messages.stop, { thread })).rejects.toMatchObject(noThread);
  const [message, reply] = [await app.latest(thread, "learner"), await app.latest(thread, "tutor")];
  const noMessage = { data: { code: "NO_MESSAGE" } };
  await expect(
    other.mutation(api.messages.sendAgain, { message, text: "Hi" }),
  ).rejects.toMatchObject(noMessage);
  await expect(other.mutation(api.messages.writeAgain, { reply })).rejects.toMatchObject(noMessage);
});

test.each([
  ["signed out", { problem: { message: "The app isn't signed in. Run:", command: "podman compose exec" } }],
  ["about to end", { endsAt: Date.UTC(2026, 11, 29), command: "podman compose exec" }],
  ["signed in", null],
])("the page can ask how the app's sign-in stands: %s", async (_name, access) => {
  const app = await learnerWithProject([]);
  vi.stubGlobal("fetch", fakeFetch(() => [], access));

  expect(await app.learner.action(api.access.check, { resume: false })).toEqual(access);
});

test("an address that can't be reached says nothing about the sign-in", async () => {
  const app = await learnerWithProject([]);
  vi.stubGlobal("fetch", () => Promise.reject(new Error("refused")));

  await expect(app.learner.action(api.access.check, { resume: true })).rejects.toThrow("refused");
});
