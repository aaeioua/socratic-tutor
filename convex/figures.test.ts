// @vitest-environment node
// LiteParse draws the pages. It is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged, sizeOf } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { makePdf } from "../tests/pdf";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest } from "./model";
import { pageOf } from "./pages";

// Drawing a page takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const PAGES = 9;
const GO_ON = [judged("other"), "Go on."];
const FIGURE = "[Figure: Four points joined by lines.]";

type App = Awaited<ReturnType<typeof learnerWithBook>>;

/** A Learner whose second book has a file that can be drawn. Its pages differ in width, which tells their pictures apart. */
async function learnerWithBook() {
  const app = await learnerInThread();
  const source = await app.addSource("Graphs");
  const pages = Array.from({ length: PAGES }, (_, i) => [{ text: `Page ${i + 1} of the file`, x: 72, y: 100 }]);
  const widths = Object.fromEntries(pages.map((_, i) => [i, 501 + i]));
  const setFile = (bytes: BlobPart) =>
    app.t.run(async ({ db, storage }) => await db.patch(source, { file: await storage.store(new Blob([bytes])) }));
  await setFile(makePdf(pages, { widths }));
  return {
    ...app,
    source,
    setFile,
    /** Adds a Concept that is introduced on the first of these pages, unless another is given. */
    async teaches(name: string, pages: Record<number, string>, introducedOn?: number) {
      const all = Object.entries(pages).map(([n, text]) => ({ n: Number(n), printed: `${Number(n) + 10}`, text }));
      const concept = await app.addConcept(name, all, source);
      await app.t.run(async (ctx) => {
        const { quotes } = (await ctx.db.get(concept))!;
        await ctx.db.patch(concept, { quotes: quotes.map((quote) => ({ ...quote, page: introducedOn })) });
        // As the vision model read them.
        for (const { n, text } of all) {
          await ctx.db.patch((await pageOf(ctx, source, n))!._id, { text: "As LiteParse read it.", vision: { text, model: "fake-1" } });
        }
      });
      return concept;
    },
    /** Has the Learner choose a Concept, which their next message begins. */
    choose: (concept: Id<"concepts">) => app.learner.mutation(api.threads.workOn, { concept, thread: app.thread }),
    async says(text: string, ...answers: Step[][]) {
      app.willAnswer(...answers);
      await app.send(text);
      await ended(app);
      return app.requests.at(-1)!;
    },
  };
}

async function ended(app: Pick<App, "read">) {
  for (let tries = 0; tries < 2000; tries++) {
    await seconds(0.1);
    await new Promise((resolve) => void realTimeout(resolve, 1));
    if ((await app.read()).at(-1)?.status !== "writing") return;
  }
  throw new Error("The reply didn't end.");
}

/** Which page of the file a picture shows. */
const pageIn = (picture: string) => Math.round((sizeOf(picture).width * 72) / 130) - 500;

/** The pages whose pictures a request has, by the place of their message, with what each is labelled. */
const picturesIn = ({ messages }: ModelRequest) =>
  messages.flatMap(({ images = [] }, i) => (images.length > 0 ? [[i, images.map(({ base64, label }) => [pageIn(base64), label])]] : []));
const shown = (...pages: number[]): unknown[] =>
  pages.map((n) => [n, expect.stringContaining(`source="S2" n="${n + 10}"`) as unknown]);

test("without a figure, the tutor gets no picture", async () => {
  const app = await learnerWithBook();
  await app.choose(await app.teaches("Paths", { 1: "A path visits each point once.", 2: "Figure 7 shows that it can end." }));
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([]);
});

test("the page with a figure comes as a picture that says which page it is", async () => {
  const app = await learnerWithBook();
  await app.choose(await app.teaches("Paths", { 1: "A path visits each point once.", 2: `See this:\n\n${FIGURE}` }));
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([[0, shown(2)]]);
});

test("of three pages with figures, the two nearest to where the Concept is introduced come, the nearest first", async () => {
  const app = await learnerWithBook();
  const pages = { 1: FIGURE, 2: "No figure.", 4: FIGURE, 5: "Here it begins.", 7: FIGURE };
  await app.choose(await app.teaches("Paths", pages, 5));
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([[0, shown(4, 7)]]);
});

test("the next Concept's pages, sent ahead, bring their own pictures", async () => {
  const app = await learnerWithBook();
  await app.setLead("tutor");
  const [first] = [await app.teaches("Paths", { 1: FIGURE }), await app.teaches("Circuits", { 2: FIGURE, 3: FIGURE, 4: "None.", 5: FIGURE })];
  await app.choose(first);
  await app.t.run(async ({ db }) => {
    for (const { _id, name } of await db.query("concepts").collect()) if (name === "Normal subgroup") await db.patch(_id, { status: "mastered" });
    const concept = (await db.get(first))!;
    // Of one Part, so that one more pass can master it.
    await db.patch(first, { parts: concept.parts.slice(0, 1) });
    for (const questionId of ["a", "b"]) {
      const entry = { type: "result" as const, part: concept.parts[0]!.id, questionId, question: questionId, answer: "Yes.", answerFrom: [], kind: "right" as const, outcome: "pass" as const, model: "fake-1" };
      await db.insert("log", { owner: "learner", project: app.project, concept: first, at: 0, entry });
    }
  });
  await app.says("Hi", [judged("other"), "Well?", asks(1, "What is a path?")]);
  const request = await app.says("It visits each point once.", GO_ON);
  expect(request.messages.at(-1)!.text).toContain("<next_concept>");
  expect(picturesIn(request)).toEqual([[0, shown(1)], [2, shown(2, 3)]]);
});

test("a Concept that the tutor goes to itself brings its pictures with its pages", async () => {
  const app = await learnerWithBook();
  await app.teaches("Paths", { 2: FIGURE });
  const request = await app.says("Paths, please.", [finds({ concept: "Paths" })], GO_ON);
  expect(picturesIn(request)).toEqual([[2, shown(2)]]);
});

test("pictures are sent once, and stay the same in the same place, also once the book has a second reading or another tag", async () => {
  const app = await learnerWithBook();
  await app.choose(await app.teaches("Paths", { 2: FIGURE }));
  const { messages: before } = await app.says("Hi", GO_ON);
  await app.t.run(async (ctx) => {
    await ctx.db.patch((await pageOf(ctx, app.source, 2))!._id, { vision: { text: "Nothing to see.", model: "fake-1" }, printed: "99" });
  });

  const request = await app.says("And now?", GO_ON);

  expect(request.messages.slice(0, before.length)).toEqual(before);
  expect(picturesIn(request)).toEqual([[0, shown(2)]]);
});

test("pictures count towards the length of a Thread, and go along again with the pages once it is shortened", async () => {
  /** Talks on a Concept with these pages until the Thread is shortened, and returns after how many messages that was. */
  const untilShortened = async (pages: Record<number, string>) => {
    const app = await learnerWithBook();
    await app.choose(await app.teaches("Paths", pages));
    for (let i = 1; i < 60; i++) {
      const request = await app.says(`Message ${i}.`, [judged("other"), `Reply ${i}. ${"So it goes. ".repeat(300)}`]);
      if (request.messages[0]!.text.includes("<earlier_messages>")) return { request, after: i };
    }
    throw new Error("The Thread was never shortened.");
  };
  const without = await untilShortened({ 2: "[Nothing: Four points joined by lines.]", 3: "None." });
  const { request, after } = await untilShortened({ 2: FIGURE, 3: FIGURE });

  expect(after).toBeLessThan(without.after);
  expect(picturesIn(request)).toEqual([[0, shown(2, 3)]]);
  expect(picturesIn(without.request)).toEqual([]);
});

test("a page that LiteParse alone has read is known by its caption", async () => {
  const app = await learnerWithBook();
  const concept = await app.teaches("Paths", { 1: "", 2: "", 3: "" });
  const texts = { 1: "So it is.\nFigure 3 shows that it ends.", 2: "The rest.\nFigure A.2. A path", 3: "FIGURE4\nMore." };
  await app.t.run(async (ctx) => {
    for (const [n, text] of Object.entries(texts)) {
      await ctx.db.patch((await pageOf(ctx, app.source, Number(n)))!._id, { text, vision: undefined });
    }
  });
  await app.choose(concept);
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([[0, shown(2, 3)]]);
});

test("a Source that isn't a PDF brings no picture, whatever its text says", async () => {
  const app = await learnerWithBook();
  const concept = await app.teaches("Paths", { 1: "", 2: "" });
  await app.t.run(async (ctx) => {
    await ctx.db.patch(app.source, { kind: "web" });
    for (const [n, text] of [[1, "Figure 1. A path"], [2, FIGURE]] as const) {
      await ctx.db.patch((await pageOf(ctx, app.source, n))!._id, { text, vision: undefined });
    }
  });
  await app.choose(concept);
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([]);
  await app.learner.mutation(api.flags.flag, { reply: (await app.read()).at(-1)!._id, reason: "not_helpful" });
  const { request } = await app.learner.query(api.flags.exported, { reply: (await app.read()).at(-1)!._id });
  expect(request.messages[0]).not.toHaveProperty("pictures");
});

test("if a picture can't be made, the reply goes on without it", async () => {
  const app = await learnerWithBook();
  await app.choose(await app.teaches("Paths", { 2: FIGURE }));
  await app.setFile("%PDF, but damaged");
  const request = await app.says("Hi", GO_ON);
  expect(picturesIn(request)).toEqual([]);
  expect(request.messages[0]!.text).toContain(FIGURE);
  expect((await app.read()).at(-1)).toMatchObject({ status: "complete", shown: "Go on." });
});

test("if one of two can't be made, the other still comes", async () => {
  const app = await learnerWithBook();
  // The file has no such page.
  await app.choose(await app.teaches("Paths", { 2: FIGURE, [PAGES + 5]: FIGURE }));
  expect(picturesIn(await app.says("Hi", GO_ON))).toEqual([[0, shown(2)]]);
});

test("no picture is stored, and an exported reply says which there were", async () => {
  const app = await learnerWithBook();
  await app.choose(await app.teaches("Paths", { 2: FIGURE }));
  const files = () => app.t.run(({ db }) => db.system.query("_storage").collect());
  const before = await files();
  const request = await app.says("Hi", GO_ON);
  expect(await files()).toEqual(before);

  const reply = (await app.read()).at(-1)!._id;
  await app.learner.mutation(api.flags.flag, { reply, reason: "not_helpful" });
  const exported = await app.learner.query(api.flags.exported, { reply });
  expect(exported.request.messages[0]).toMatchObject({ pictures: [{ page: 2, printed: "12", tag: "S2" }] });
  expect(JSON.stringify(exported)).not.toContain(request.messages[0]!.images![0]!.base64.slice(0, 200));
});
