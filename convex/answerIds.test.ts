// An answer and its question are known by ID, also when two have the same words or a question is put in other words.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerWithQuestion } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Kind } from "./policy";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerWithQuestion>>;
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];
const REWORDED = asks(1, "When is N a normal subgroup?", "Yes.");

const misread = async (app: App) => {
  const { _id } = (await app.read()).find(({ result }) => result)!;
  await app.learner.mutation(api.messages.photoWasMisread, { reply: _id });
};
const outcomes = async (app: App) =>
  (await app.details()).parts.flatMap(({ results }) => results.map(({ answer, outcome, withdrawn }) => [answer, withdrawn ? "withdrawn" : outcome]));

test.each([0, 1, 2])("an answer has a photo if message %i of the gap, what was there and the reason had one", async (withPhoto) => {
  const app = await learnerWithQuestion();
  const says = (i: number, text: string, answer: Step[]) => (i === withPhoto ? app.saysWithPhoto(text, answer) : app.says(text, answer));
  await says(0, "[?], so yes.", reply("unreadable"));
  await says(1, "Index 2", reply("right_no_reason"));
  await says(2, "Index 2", reply("right"));

  expect((await app.read()).at(-1)!.result).toMatchObject({ hadPhoto: true });
});

test.each([REWORDED, ""])("after a misread \"I don't know\", no answer counts to the question as it is put again: %j", async (again) => {
  const app = await learnerWithQuestion();
  await app.saysWithPhoto("No idea.", reply("dont_know", again));
  await misread(app);
  await app.says("Never.", reply("wrong"));
  expect(await outcomes(app)).toEqual([["No idea.", "withdrawn"], ["Never.", "not_counted"]]);
});

test("nor if the photo is said to be misread while the question is being put in other words", async () => {
  const app = await learnerWithQuestion();
  app.willAnswer([judged("dont_know"), "Not ", 3000, "so.", REWORDED]);
  const photo = await app.t.run(async (ctx) => {
    const file = await ctx.storage.store(new Blob(["work"], { type: "image/jpeg" }));
    return await ctx.db.insert("unsentPhotos", { owner: "learner", file });
  });
  await app.learner.mutation(api.messages.send, { thread: app.thread, text: "No idea.", photos: [photo] });
  await vi.advanceTimersByTimeAsync(1000);
  expect((await app.read()).at(-1)!.status).toBe("writing");
  // Its result comes with the end of the reply.
  await app.replyEnds();
  await misread(app);
  await app.says("Never.", reply("wrong"));
  expect(await outcomes(app)).toEqual([["No idea.", "withdrawn"], ["Never.", "not_counted"]]);
});

/** Text that fills a Thread quickly. */
const long = (letters: number) => "So it goes. ".repeat(letters / 12);
async function untilRestart(app: App) {
  const size = () => app.requests.at(-1)!.messages.map(({ text }) => text).join("\n");
  for (let i = 0; i < 40; i++) {
    const before = size().length;
    await app.says(`Message ${i}.`, [judged("other"), `Reply. ${long(9000)}`]);
    if (size().length < before) return size();
  }
  throw new Error("The model was never started again.");
}

test("a withdrawn result of one question says nothing of another with the same words", async () => {
  const app = await learnerWithQuestion();
  const same = asks(2, "Why is it so?", "Because.");
  await app.says("Yes.", reply("right", same));
  await app.says("Its cosets agree.", reply("right"));
  await untilRestart(app);
  await app.says("Ask me again.", reply("other", same));
  await app.says("Magic.", reply("wrong"));
  await app.says("I was right!", [judged("pushback", { misjudged: true, misjudgedAnswer: "Magic" }), "You were."]);

  const sent = await untilRestart(app);

  expect(sent).toMatch(/Why is it so\? \(.*right.*\)/);
});
