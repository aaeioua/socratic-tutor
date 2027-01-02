// What a model with little context is given, and what waits for Ollama.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, finds, ideal, noting, outline, partsFor } from "../tests/chapterBook";
import { finds as looksFor, judged } from "../tests/fakeModel";
import { SMALL } from "../tests/fakeOllama";
import type { OllamaRequest } from "../tests/fakeOllama";
import { PAGES } from "../tests/learnerInThread";
import { BESIDE, bookOnOllama, onOllama } from "../tests/onOllama";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import { api } from "./_generated/api";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const textOf = ({ messages }: OllamaRequest) => messages.map(({ content }) => content).join("\n");
const long = (letters: number) => "So it goes. ".repeat(letters / 12);

test("a Thread is shortened before it gets too long for the model's context, with room for the reply", async () => {
  const app = await onOllama();
  await app.hears("Call me Kim.");
  for (let i = 1; i <= 25; i++) {
    const reply = await app.hears(`Message ${i}.`, [judged("other"), `Reply ${i}. ${long(6000)}`]);
    expect(reply).toMatchObject({ role: "tutor", status: "complete" });
  }
  // Dense maths comes to 2.2 characters a token. Even that would leave some for the reply.
  const longest = Math.max(...app.requests.map((request) => textOf(request).length));
  expect(longest / 2.2).toBeLessThan(30_000);
  // And it isn't shortened at every message.
  const starts = app.requests.filter((request, i) => i > 0 && textOf(request).length < textOf(app.requests[i - 1]!).length);
  expect(starts.length).toBeLessThan(13);
  const last = textOf(app.requests.at(-1)!);
  expect(last).toContain("Call me Kim.");
  expect(last).toContain(PAGES[0]!.text);
});

test("after a change to a model with a smaller context, the next message in a long Thread works", async () => {
  const app = await onOllama();
  await app.setContext(131_072);
  for (let i = 1; i <= 6; i++) await app.hears(`Message ${i}.`, [judged("other"), `Reply ${i}. ${long(9600)}`]);
  app.state.models.push({ ...SMALL, name: "middling:3b", context: 32_768 });
  await app.choose("tutoring", "middling:3b");

  const reply = await app.hears("Go on.", [judged("other"), "Gladly."]);

  expect(reply).toMatchObject({ shown: "Gladly.", status: "complete" });
  const sent = textOf(app.requests.at(-1)!);
  for (let i = 1; i <= 6; i++) expect(sent).toContain(`Message ${i}.`);
});

test("what the tutor looks up doesn't fit beside a long Thread, which is shortened for it when the message is sent again", async () => {
  const app = await onOllama();
  for (let i = 1; i <= 4; i++) await app.hears(`Message ${i}.`, [judged("other"), `Reply ${i}. ${long(9600)}`]);
  await app.addPages([{ n: 200, printed: "188", text: long(90_000) }]);

  const looksUp = [looksFor({ pages: [188] })];
  const message = await app.hears("What is on page 188?", looksUp);
  expect(message).toMatchObject({ role: "learner", status: "waiting", problem: { message: expect.stringContaining("The context has 32,768") as string } });

  app.answers.push(looksUp, [judged("other"), "This."]);
  await app.sendAgain();
  expect((await app.read()).at(-1)).toMatchObject({ shown: "This.", status: "complete" });
});

describe("a Chapter that doesn't fit", () => {
  test("is split into stretches that do", async () => {
    const app = await bookOnOllama();
    await app.lengthen(app.source, { 5: 20_000, 6: 20_000, 7: 20_000, 8: 20_000 });
    const shown: number[][] = [];
    app.answerWith(noting(shown, finds([definition])), partsFor(1), noting(shown, finds([ideal])), partsFor(1));
    const thread = await app.start(app.rings);
    expect(await app.reaches(thread, "found")).toMatchObject({ added: 2 });
    expect([...new Set(shown.flat())]).toEqual([5, 6, 7, 8]);
    expect(shown).toHaveLength(2);
    // With room for the list of Concepts, also for dense maths.
    for (const request of app.requests) expect(textOf(request).length / 2.2).toBeLessThan(28_000);
  });

  test("isn't split once the Learner raises the context, and what was found in a shorter stretch isn't taken for the whole", async () => {
    const app = await bookOnOllama();
    await app.lengthen(app.source, { 5: 20_000, 6: 20_000, 7: 20_000, 8: 20_000 });
    const shown: number[][] = [];
    // The second request, for the Parts, fails. The first reply is kept.
    app.answerWith(noting(shown, finds([definition])), ["Nonsense."]);
    const thread = await app.start(app.rings);
    await app.reaches(thread, "waiting");
    expect(shown).toHaveLength(1);

    await app.setContext(131_072);
    app.answerWith(noting(shown, finds([definition, ideal])), partsFor(2));
    expect(await app.reaches(thread, "found")).toMatchObject({ added: 2 });
    expect(shown.at(-1)).toEqual([5, 6, 7, 8]);
  });
});

test("a book without an outline has its contents list read in a request that fits", async () => {
  const app = await bookOnOllama();
  const pdf = makePdf(Array.from({ length: 30 }, (_, i) => prose(numberedWords(300, `page${i}word`))));
  const file = await app.t.run((ctx) => ctx.storage.store(new Blob([pdf])));
  app.answerWith([JSON.stringify({ entries: [] })]);
  const source = await app.learner.mutation(api.sources.add, { project: app.project, file, fileName: "Plain.pdf" });
  await app.settled(source);
  expect(textOf(app.requests.at(-1)!).length / 2.2).toBeLessThan(28_000);
});

const withMaths = () => makePdf(Array.from({ length: 12 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }]), { outline });
const PAGE_READ = "A formula, $x^2 + y^2 = z^2$, and some words around it.";

describe("pages with maths", () => {
  test("are read one at a time, so that the tutor doesn't wait behind several", async () => {
    const app = await bookOnOllama(withMaths());
    await app.choose("reading", "seer:4b");
    let [now, most] = [0, 0];
    app.answerIf(({ messages }) => {
      if (!messages.some(({ images = [] }) => images.length > 0)) return undefined;
      most = Math.max(most, ++now);
      setTimeout(() => {
        now -= 1;
      }, 3000);
      return [3000, PAGE_READ];
    });
    app.answerWith(finds([definition, ideal]), partsFor(2));
    await app.start(app.rings);
    await app.until(() => app.learner.query(api.pages.reading, { source: app.source }), ({ progress }) => progress !== null);
    await app.until(() => app.learner.query(api.pages.reading, { source: app.source }), ({ progress }) => progress === null);
    expect(most).toBe(1);
    expect(await app.learner.query(api.pages.text, { source: app.source, n: 5 })).toMatchObject({ state: "read" });
  });

  test("stay as the file has them without a model that reads them, which the app says, until there is one", async () => {
    const app = await bookOnOllama(withMaths());
    await app.readNoPages();
    app.answerWith(finds([definition, ideal]), partsFor(2));
    const thread = await app.start(app.rings);
    await app.reaches(thread, "found");

    const reading = () => app.learner.query(api.pages.reading, { source: app.source });
    expect(await app.until(reading, ({ problem }) => problem !== undefined)).toEqual({
      progress: null,
      problem: { message: "No model is set for reading pages, so the app goes by the text in the file itself.", ofKey: true },
      mayHaveErrors: [],
    });
    expect(await app.learner.query(api.pages.text, { source: app.source, n: 5 })).toMatchObject({ state: "unread", text: expect.stringContaining("p5w12") as string });
    expect(await app.learner.query(api.pages.state, { source: app.source, n: 5 })).toBeNull();
    await expect(app.learner.mutation(api.pages.readAgain, { source: app.source, n: 5, stronger: false })).rejects.toMatchObject({ data: { message: "No model is set for reading pages. Choose one in Settings, under Models." } });

    app.answerIf(({ messages }) => (messages.some(({ images = [] }) => images.length > 0) ? [PAGE_READ] : undefined));
    await app.choose("reading", "seer:4b");
    await app.until(reading, ({ progress, problem }) => progress === null && problem === undefined);
    expect(await app.learner.query(api.pages.text, { source: app.source, n: 5 })).toMatchObject({ state: "read" });
  });
});

test("a Chapter that waits for Ollama goes on once the Learner looks at its models again", async () => {
  const app = await bookOnOllama();
  app.state.isDown = true;
  const thread = await app.start(app.rings);
  expect(await app.reaches(thread, "waiting")).toMatchObject({ problem: { message: expect.stringContaining("can't reach Ollama") as string } });
  app.answerWith(finds([definition, ideal]), partsFor(2));
  app.state.isDown = false;
  await app.offered();
  expect(["queued", "finding"]).toContain((await app.progress(thread))!.state);
  await app.reaches(thread, "found");
});

test("a Chapter that waits for Ollama goes on once the tutor has answered", async () => {
  const app = await bookOnOllama();
  await app.choose("tutoring", "seer:4b");
  app.state.isDown = true;
  const thread = await app.start(app.rings);
  await app.reaches(thread, "waiting");
  app.state.isDown = false;
  app.answerIf(({ messages }) => (messages.at(-1)!.content.includes("<learner>") ? [judged("other"), "Hello."] : undefined));
  app.answerWith(finds([definition, ideal]), partsFor(2));
  // So that it can't just be its next try.
  await app.t.run(async (ctx) => {
    for (const { _id } of await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "paused")).collect()) await ctx.db.patch(_id, { attempts: 99 });
  });
  await app.learner.mutation(api.messages.send, { thread, text: "Hi" });
  expect(await app.reaches(thread, "found")).toMatchObject({ added: 2 });
});

test("a Chapter whose model is gone goes on with the Ollama beside the app once the Learner removes the address of their own", async () => {
  const app = await bookOnOllama();
  app.state.models = [];
  const thread = await app.start(app.rings);
  expect(await app.reaches(thread, "waiting")).toMatchObject({ problem: { message: expect.stringContaining("doesn't have seer:4b any more") as string } });

  vi.stubEnv("OLLAMA_BESIDE", BESIDE);
  app.answerWith(finds([definition, ideal]), partsFor(2));
  await app.learner.mutation(api.ollamaAddress.remove, {});
  expect(["queued", "finding"]).toContain((await app.progress(thread))!.state);
  await app.reaches(thread, "found");
});
