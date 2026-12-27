import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import { learnerWithQuestion, PAGES } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { ModelRequest } from "./model";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerWithQuestion>>;

const textOf = ({ messages }: ModelRequest) => messages.map(({ text }) => text).join("\n");
const count = (request: ModelRequest, words: string) => textOf(request).split(words).length - 1;
/** Text that fills a Thread quickly. */
const long = (letters: number) => "So it goes. ".repeat(letters / 12);

/** Talks on until the model is sent less than the time before, and returns what it was sent then. */
async function untilRestart(app: App, { from = 1, letters = 9000 } = {}) {
  for (let i = from; i < from + 40; i++) {
    const before = textOf(app.requests.at(-1)!).length;
    await app.says(`Message ${i}.`, [judged("other"), `Reply ${i}. ${long(letters)}`]);
    const request = app.requests.at(-1)!;
    if (textOf(request).length < before) return { request, last: i };
  }
  throw new Error("The model was never started again.");
}

test("a Thread that gets long goes on from what the Learner wrote, the questions and the last exchanges", async () => {
  const app = await learnerWithQuestion();
  await app.says("End every explanation with a line that starts with In short.", [judged("other"), "I will."]);
  await app.says("Yes.", [judged("right"), "Right.", asks(2, "Are kernels normal?", "Always.")]);
  await app.says(`Hm. ${"x".repeat(700)}`, [judged("wrong"), "Not so.", asks(2, "What does conjugating do?", "It stays.")]);

  const { request, last } = await untilRestart(app);

  const sent = textOf(request);
  expect(sent).toContain("End every explanation with a line that starts with In short.");
  expect(sent).toContain(`Hm. ${"x".repeat(596)} [cut]`);
  expect(sent).not.toContain("x".repeat(597));
  expect(sent).toMatch(/Is N normal in G\? \(.*right.*\)/);
  expect(sent).toMatch(/Are kernels normal\? \(.*wrong.*\)/);
  // The last six exchanges, and the message to answer.
  const replies = request.messages.filter(({ role }) => role === "tutor").map(({ text }) => /Reply \d+/.exec(text)?.[0]);
  expect(replies).toEqual([6, 5, 4, 3, 2, 1].map((back) => `Reply ${last - back}`));
  expect(request.messages.at(-1)!.text).toContain(`<learner>\nMessage ${last}.\n</learner>`);
  expect(request.messages.at(-1)!.text).toContain("Open question, on part 2: What does conjugating do?");
  // What the model was given once is there once.
  expect(count(request, PAGES[0]!.text)).toBe(1);
  expect(count(request, "<book_contents>")).toBe(1);
  // The Learner notices nothing.
  const shown = (await app.read()).map(({ shown }) => shown);
  expect(shown).toHaveLength(2 * (4 + last));
  expect(shown[1]).toBe("Let's begin. Is N normal?");
  expect(app.requests).toHaveLength(4 + last);
});

test("between restarts, what was sent is only added to, and each restart keeps what came before the last", async () => {
  const app = await learnerWithQuestion();
  await app.says("Call me Kim.", [judged("other"), "Kim it is."]);
  await app.says("Yes.", [judged("right"), "Right."]);
  const first = await untilRestart(app);
  const start = app.requests.length - 1;

  const second = await untilRestart(app, { from: first.last + 1 });

  const between = app.requests.slice(start, -1);
  expect(between.length).toBeGreaterThan(1);
  for (const [i, request] of between.slice(1).entries()) {
    const before = between[i]!.messages;
    expect(request.messages.slice(0, before.length)).toEqual(before);
  }
  for (const words of ["Call me Kim.", "- Message 1.", "Is N normal in G?", PAGES[0]!.text, "<book_contents>"]) {
    expect(count(second.request, words)).toBe(1);
  }
  // Every message once, whether in the list or in full.
  for (let i = 1; i <= second.last; i++) expect(count(second.request, `Message ${i}.`)).toBe(1);
  expect(count(second.request, "Reply 1.")).toBe(0);
});

test("hints carry on from where they were", async () => {
  const app = await learnerWithQuestion();
  const smaller = asks(1, "How many cosets has N?", "Two.");
  await app.says("No.", [judged("wrong"), "Not so.", smaller]);
  await app.says("One.", [judged("wrong"), "No.", smaller]);

  await untilRestart(app);
  await app.says("Three.", [judged("wrong"), "It is so, since its cosets agree.", asks(1, "And here?")]);

  const { explained, openQuestion } = (await app.t.run((ctx) => ctx.db.get(app.thread)))!;
  // The third failed reply has it explained, and one question gives one result.
  expect(explained).toEqual(["part-a"]);
  expect(openQuestion).toMatchObject({ question: "And here?", tries: 0 });
  expect(await app.outcomes()).toEqual([["wrong", "miss"]]);
});

test("a page from before the restart can still be cited", async () => {
  const app = await learnerWithQuestion();
  await untilRestart(app);
  await app.says("Where was that?", [judged("asks_fact"), 'It is normal [p. 126 "if its cosets agree"].']);
  expect((await app.read()).at(-1)!.citations).toMatchObject([{ source: app.source, page: 138, found: true }]);
});

test("an earlier Concept's pages are sent again when the Thread goes back to it after a restart", async () => {
  const app = await learnerWithQuestion();
  await app.addConcept("Rings", [{ n: 200, printed: "188", text: "A ring has two operations." }]);
  await app.says("On to rings.", [finds({ concept: "Rings" })], [judged("other"), "What is a ring?"]);
  const { request } = await untilRestart(app);
  expect(count(request, "A ring has two operations.")).toBe(1);
  expect(count(request, PAGES[0]!.text)).toBe(0);

  await app.says("Back to normal subgroups.", [finds({ concept: "Normal subgroup" })], [judged("other"), "Well?"]);

  expect(count(app.requests.at(-1)!, PAGES[0]!.text)).toBe(1);
});

test("the pages stay when the Thread has come back to their Concept before a restart", async () => {
  const app = await learnerWithQuestion();
  await app.addConcept("Rings", [{ n: 200, printed: "188", text: "A ring has two operations." }]);
  for (let i = 1; i <= 9; i++) await app.says("Go on.", [judged("other"), long(9000)]);
  await app.says("On to rings.", [finds({ concept: "Rings" })], [judged("other"), "What is a ring?"]);
  await app.says("Back to normal subgroups.", [finds({ concept: "Normal subgroup" })], [judged("other"), "Well?"]);
  const { request } = await untilRestart(app);
  // The move back is still among the last exchanges.
  expect(count(request, "Back to normal subgroups.")).toBe(1);
  expect(count(request, "You were given its pages earlier")).toBe(1);
  expect(count(request, PAGES[0]!.text)).toBe(1);
});

test("a Concept with many pages doesn't push out what the Learner wrote, or restart at every message", async () => {
  const app = await learnerWithQuestion();
  const pages = Array.from({ length: 40 }, (_, i) => ({ n: 300 + i, printed: `${288 + i}`, text: long(4200) }));
  await app.addConcept("Rings", pages);
  await app.says("Call me Kim.", [judged("other"), "Kim it is."]);
  await app.says("On to rings.", [finds({ concept: "Rings" })], [judged("other"), "What is a ring?"]);

  for (let i = 1; i <= 30; i++) await app.says(`Message ${i}.`, [judged("other"), `Reply ${i}. ${long(4200)}`]);

  expect(count(app.requests.at(-1)!, "Call me Kim.")).toBe(1);
  const restarts = await app.t.run((ctx) => ctx.db.query("restarts").collect());
  expect(restarts.length).toBeGreaterThan(0);
  expect(restarts.length).toBeLessThan(5);
});

test("a question that was left for another Concept is still among those asked", async () => {
  const app = await learnerWithQuestion();
  await app.addConcept("Rings", [{ n: 200, printed: "188", text: "A ring has two operations." }]);
  await app.says("On to rings.", [finds({ concept: "Rings" })], [judged("other"), "Well?", asks(1, "What is a ring?")]);
  const { request, last } = await untilRestart(app);
  expect(textOf(request)).toContain("- Is N normal in G? (");
  const goesLater = /- What is a ring\? \((.*)\)/;
  const [, open] = goesLater.exec(textOf(request))!;

  // How it goes after the restart is there at the next one.
  await app.says("A set with two operations.", [judged("right"), "Right."]);
  const second = await untilRestart(app, { from: last + 1 });
  const [, closed] = goesLater.exec(textOf(second.request))!;
  expect(open).not.toContain("right");
  expect(closed).toContain("right");
});

test("a long message isn't cut in the middle of a sign", async () => {
  const app = await learnerWithQuestion();
  await app.says(`${"x".repeat(599)}😀 and more`, [judged("other"), "Ok."]);
  const { request } = await untilRestart(app);
  expect(textOf(request)).toContain(`- ${"x".repeat(599)} [cut]`);
});

test("very long exchanges leave room for three, and then for the Learner's newest messages", async () => {
  const app = await learnerWithQuestion();
  for (let i = 1; i <= 300; i++) {
    // Short ones first, so that many are listed.
    await app.t.run(async (ctx) => {
      const words = `Early ${i}. ${"y".repeat(500)}`;
      const row = { owner: "learner", thread: app.thread, status: "complete" } as const;
      await ctx.db.insert("messages", { ...row, n: 2 * i + 1, role: "learner", shown: words, sent: words });
      await ctx.db.insert("messages", { ...row, n: 2 * i + 2, role: "tutor", shown: "Ok.", sent: `${judged("other")}Ok.` });
    });
  }
  for (let i = 1; i <= 3; i++) await app.says(`Late ${i}.`, [judged("other"), `Reply ${i}. ${long(24_000)}`]);

  await app.says("And now?", [judged("other"), "Go on."]);

  const kept = app.requests.map(({ messages }) => messages.filter(({ role }) => role === "tutor").length);
  expect(Math.min(...kept.slice(1))).toBe(3);
  const request = app.requests.at(-1)!;
  expect(count(request, "Early 1.")).toBe(0);
  expect(count(request, "Early 300.")).toBe(1);
});

test("a message that can't fit waits, and says how much room it needs", async () => {
  const app = await learnerWithQuestion();
  const pages = Array.from({ length: 40 }, (_, i) => ({ n: 300 + i, printed: `${288 + i}`, text: long(21_000) }));
  await app.addConcept("Rings", pages);

  await app.says("On to rings.", [finds({ concept: "Rings" })]);

  const last = (await app.read()).at(-1)!;
  expect(last).toMatchObject({ role: "learner", shown: "On to rings.", status: "waiting" });
  expect(last.problem!.message).toMatch(/about 3\d\d,000 tokens/);
  await app.says("Then not.", [judged("other"), "Fine."]);
});

test("photos count towards the length, and go when only the text of their message is kept", async () => {
  const app = await learnerWithQuestion();
  const photos = (request: ModelRequest) => request.messages.flatMap(({ images = [] }) => images).length;
  // Their texts alone come to about a tenth of what has a Thread shortened.
  let last = 0;
  do {
    last++;
    await app.saysWithPhoto(`Work ${last}.`, [judged("other"), `Reply ${last}.`]);
  } while (count(app.requests.at(-1)!, "Reply 1.") > 0 || last === 1);

  const request = app.requests.at(-1)!;
  expect(textOf(request).length).toBeLessThan(60_000);
  expect(textOf(request)).toContain("- Work 1.\n");
  // Those of the last exchanges stay, and that of the message to answer.
  expect(photos(request)).toBe(7);
  expect(photos(app.requests.at(-2)!)).toBe(last - 1);
  expect((await app.read()).filter(({ photos }) => photos)).toHaveLength(last);
});

test("a Thread that was shortened has a Concept's new name and Parts from the next message", async () => {
  const app = await learnerWithQuestion();
  const { last } = await untilRestart(app);
  const { _id: concept } = await app.concept();
  await app.learner.mutation(api.conceptEdits.rename, { concept, name: "Invariant subgroup" });
  await app.learner.mutation(api.conceptEdits.addPart, { concept, text: "how to test it" });
  await app.says(`Message ${last + 1}.`, [judged("other"), "Go on."]);
  const sent = app.requests.at(-1)!.messages.at(-1)!.text;
  expect(sent).toMatch(/<book_contents>[^]*- Invariant subgroup/);
  expect(sent).toMatch(/Concept: Invariant subgroup\. [^]*3\. how to test it/);
});
