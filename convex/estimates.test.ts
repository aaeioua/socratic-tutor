// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, finds, ideal, twoParts } from "../tests/chapterBook";
import { seconds } from "../tests/learnerInThread";
import { bookOnOllama } from "../tests/onOllama";
import { withBooks } from "../tests/onOpenRouter";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 10) });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type Books = Awaited<ReturnType<typeof withBooks>>;
type App = Pick<Books["app"], "learner" | "t" | "until">;
type Job = "tutoring" | "concept_map" | "reading";

const about = (amount: number) => expect.closeTo(amount, 2) as number;
const estimatesOf = ({ learner }: Pick<App, "learner">) => ({
  start: (chapter: Id<"chapters">) => learner.query(api.estimates.start, { chapter }),
  starts: (source: Id<"sources">) => learner.query(api.estimates.starts, { source }),
  book: (source: Id<"sources">) => learner.query(api.estimates.wholeBook, { source }),
  findAgain: (chapter: Id<"chapters">) => learner.query(api.estimates.findAgain, { chapter }),
  readAgain: (chapter: Id<"chapters">, stronger = false) => learner.query(api.estimates.readAgain, { chapter, stronger }),
});

/** Counts the pages of a book that have to be read, which asks no model. */
async function count({ learner, until }: App, source: Id<"sources">) {
  await learner.mutation(api.wholeBook.countPages, { source });
  await until(() => learner.query(api.wholeBook.get, { source }), ({ pages }) => pages.left !== undefined);
}

/** Two books on OpenRouter, with what the app goes by for a Chapter's length. */
async function books() {
  const all = await withBooks();
  const { app, first, second } = all;
  await app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: second.project });
  const choose = (job: Job, model: string, provider?: "openrouter") => app.learner.action(api.modelSettings.chooseModel, { project: first.project, job, model, provider });
  const isDone = async ({ source, project }: typeof first) => {
    await app.until(all.reading(source), ({ progress }) => progress === null);
    await app.until(() => app.concepts(project), (found) => found.length > 0);
    await seconds(30);
  };
  return { ...all, ...estimatesOf(app), choose, isDone };
}

/** Makes a Chapter as long as the one of 41 pages on which the costs were measured. */
const asMeasured = ({ t }: App, chapter: Id<"chapters">) =>
  t.run(async (ctx) => {
    await ctx.db.patch(chapter, { firstPage: 1, lastPage: 41, length: 95_000 });
  });

describe("before a Chapter was done", () => {
  test("starting one comes to what was measured for its length, its pages and the listed prices", async () => {
    const { app, first, start, requests } = await books();
    await asMeasured(app, first.rings);
    expect(await start(first.rings)).toEqual({
      costs: [
        { job: "concept_map", kind: "paid", charge: about(0.27) },
        { job: "reading", kind: "paid", charge: about(0.08) },
      ],
    });
    expect(requests).toEqual([]);
  });

  test("a book that was added before the app kept its length goes by its pages", async () => {
    const { app, first, start } = await books();
    await asMeasured(app, first.rings);
    await app.t.run((ctx) => ctx.db.patch(first.rings, { length: undefined }));
    expect((await start(first.rings)).costs[0]).toEqual({ job: "concept_map", kind: "paid", charge: about(0.27) });
  });

  test("every Chapter that can be started has the same estimate in the list", async () => {
    const { first, start, starts } = await books();
    const all = await starts(first.source);
    expect(all.map(({ chapter }) => chapter)).toEqual([first.groups, first.rings, first.fields]);
    expect(all[1]).toEqual({ chapter: first.rings, ...(await start(first.rings)) });
  });

  test("what the whole book's buttons were asked for isn't counted again", async () => {
    const { app, first, start, isDone } = await books();
    await count(app, first.source);
    await app.learner.mutation(api.wholeBook.readPages, { source: first.source });
    expect((await start(first.rings)).costs.map(({ job }) => job)).toEqual(["concept_map"]);
    await app.learner.mutation(api.wholeBook.findConcepts, { source: first.source });
    expect(await start(first.rings)).toEqual({ costs: [] });
    await isDone(first);
  });
});

describe("once a Chapter was done", () => {
  test("the others come to what it was charged, in every Project with the same model and effort", async () => {
    const { app, first, second, start, state, choose, isDone } = await books();
    const before = await start(second.groups);
    state.charge = 0.02;
    await app.start(first.rings);
    await isDone(first);
    // Two requests for its Concepts, and one for each of its four pages.
    const real = [
      { job: "concept_map", kind: "paid", charge: about(0.04) },
      { job: "reading", kind: "paid", charge: about(0.08) },
    ];
    expect(before.costs).not.toEqual(real);
    expect((await start(first.groups)).costs).toEqual(real);
    expect((await start(second.groups)).costs).toEqual(real);
    expect(await start(first.rings)).toEqual({ costs: [] });

    await app.learner.mutation(api.modelSettings.chooseEffort, { project: second.project, job: "concept_map", effort: "high" });
    expect((await start(second.groups)).costs).toEqual([before.costs[0], real[1]]);
    await choose("concept_map", "anthropic/claude-opus-5.6", "openrouter");
    expect((await start(first.groups)).costs).toEqual([before.costs[0], real[1]]);
  });

  test("doing it again is estimated too, by the model that the Learner picks", async () => {
    const { app, first, findAgain, readAgain, state, isDone } = await books();
    state.charge = 0.02;
    await app.start(first.rings);
    await isDone(first);
    expect((await findAgain(first.rings)).costs).toEqual([{ job: "concept_map", kind: "paid", charge: about(0.04) }]);
    expect((await readAgain(first.rings)).costs).toEqual([{ job: "reading", kind: "paid", charge: about(0.08) }]);
    // Sonnet has read none yet, and costs twenty times as much as Haiku.
    expect((await readAgain(first.rings, true)).costs).toEqual([{ job: "reading", kind: "paid", charge: about(0.16) }]);
  });

  test("looking for its Concepts again doesn't make one Chapter count for two", async () => {
    const { app, first, start, state, isDone } = await books();
    state.charge = 0.02;
    await app.start(first.rings);
    await isDone(first);
    await app.learner.mutation(api.findAgain.start, { chapter: first.rings });
    await app.until(() => app.learner.query(api.chapters.list, { source: first.source }), ({ chapters }) => chapters[1]!.again?.state === "found");
    await seconds(10);
    await app.learner.mutation(api.findAgain.dismiss, { chapter: first.rings });
    expect((await start(first.groups)).costs[0]).toEqual({ job: "concept_map", kind: "paid", charge: about(0.04) });
  });
});

describe("the whole book", () => {
  const MONTHLY = { period: "monthly" as const, resetsAt: "2027-02-01T00:00:00.000Z" };

  test("its buttons show what is left of the spending limit, and whether the job will pause", async () => {
    const { app, first, book, state } = await books();
    await count(app, first.source);
    const look = async (left: number) => {
      state.cap = { limit: 10, left, ...MONTHLY };
      await app.learner.action(api.openRouterKey.refresh);
      return await book(first.source);
    };
    const enough = await look(6.6);
    expect(enough).toMatchObject({
      chapters: { costs: [{ job: "concept_map", kind: "paid", charge: about(0.58) }], cap: { limit: 10, left: 6.6, period: "monthly" }, willPause: false },
      pages: { costs: [{ job: "reading", kind: "paid", charge: about(0.02) }], willPause: false },
    });
    // The last dollar is kept for tutoring, so only half a dollar may be used.
    expect(await look(1.5)).toMatchObject({ chapters: { cap: { left: 1.5 }, willPause: true }, pages: { willPause: false } });
    expect(await look(0.3)).toMatchObject({ chapters: { willPause: true }, pages: { willPause: true } });
    vi.setSystemTime(Date.UTC(2027, 1, 2));
    expect(await book(first.source)).toMatchObject({ chapters: { cap: { left: 10 }, willPause: false } });
  });

  test("has no estimate for its pages until they are counted, and only for what is left", async () => {
    const { app, first, book, choose, isDone } = await books();
    expect(await book(first.source)).not.toHaveProperty("pages");
    await app.start(first.rings);
    await isDone(first);
    await count(app, first.source);
    await choose("reading", "free", "openrouter");
    expect((await book(first.source)).pages!.costs).toEqual([{ job: "reading", kind: "free", requests: 8 }]);
  });
});

describe("where nothing is charged for a request", () => {
  test("Claude is only named", async () => {
    const { app, first, start, book, requests } = await books();
    await app.learner.action(api.modelSettings.chooseProvider, { provider: "claude", project: first.project });
    await count(app, first.source);
    expect(await start(first.rings)).toEqual({ costs: [{ job: "concept_map", kind: "claude" }, { job: "reading", kind: "claude" }] });
    const ofBook = { willPause: false };
    expect(await book(first.source)).toEqual({ chapters: { ...ofBook, costs: [{ job: "concept_map", kind: "claude" }] }, pages: { ...ofBook, costs: [{ job: "reading", kind: "claude" }] } });
    expect(requests).toEqual([]);
  });

  test("free models have the number of requests, and on how many days there are that many", async () => {
    const { app, first, start, book, choose, state } = await books();
    await choose("concept_map", "free", "openrouter");
    await choose("reading", "free", "openrouter");
    await asMeasured(app, first.rings);
    const look = async (left: number) => {
      state.free = { left, limit: 50 };
      await app.learner.action(api.openRouterKey.refresh);
      return await start(first.rings);
    };
    // Each day, 20 of the 50 are kept for tutoring.
    expect(await look(50)).toEqual({ costs: [{ job: "concept_map", kind: "free", requests: 2 }, { job: "reading", kind: "free", requests: 41 }], days: 2 });
    expect(await look(10)).toMatchObject({ days: 3 });
    expect((await book(first.source)).chapters).toEqual({ costs: [{ job: "concept_map", kind: "free", requests: 6 }], days: 2, willPause: false });
    expect(await start(first.groups)).toMatchObject({ days: 2 });
    await look(50);
    expect(await start(first.groups)).toMatchObject({ days: 1 });
  });

  test("Ollama has the number of requests, which are more where a Chapter doesn't fit its context", async () => {
    const app = await bookOnOllama();
    app.answerWith(finds([definition, ideal]), twoParts);
    const { start } = estimatesOf(app);
    const ofMap = async () => (await start(app.rings)).costs[0];
    expect(await ofMap()).toEqual({ job: "concept_map", kind: "ollama", requests: 2 });
    await asMeasured(app, app.rings);
    expect(await ofMap()).toEqual({ job: "concept_map", kind: "ollama", requests: 6 });
    await app.readNoPages();
    expect((await start(app.rings)).costs).toHaveLength(1);
  });

  test("two providers are counted each in its own way", async () => {
    const { app, first, start, choose } = await books();
    await choose("reading", "claude-haiku-5-5");
    await asMeasured(app, first.rings);
    expect(await start(first.rings)).toEqual({ costs: [{ job: "concept_map", kind: "paid", charge: about(0.27) }, { job: "reading", kind: "claude" }] });
    await choose("concept_map", "free", "openrouter");
    expect((await start(first.rings)).costs).toEqual([{ job: "concept_map", kind: "free", requests: 2 }, { job: "reading", kind: "claude" }]);
  });
});

describe("a price that isn't known", () => {
  test("gives no number and holds nothing up, until a Chapter was done", async () => {
    const { app, first, start, choose, state, isDone } = await books();
    await choose("concept_map", "plain/riddle", "openrouter");
    expect((await start(first.rings)).costs[0]).toEqual({ job: "concept_map", kind: "paid" });
    state.charge = 0.02;
    await app.start(first.rings);
    await isDone(first);
    expect((await start(first.groups)).costs[0]).toEqual({ job: "concept_map", kind: "paid", charge: about(0.04) });
  });

  test("of a model chosen with an older version is looked up when the app starts", async () => {
    const { app, first, start } = await books();
    const known = await start(first.rings);
    await app.t.run(async (ctx) => {
      const { models } = (await ctx.db.get(first.project))!;
      await ctx.db.patch(first.project, { models: { ...models, concept_map: { ...models!.concept_map!, price: undefined } } });
    });
    expect((await start(first.rings)).costs[0]).toEqual({ job: "concept_map", kind: "paid" });
    await app.t.mutation(internal.carryOn.start, {});
    await seconds(1);
    expect(await start(first.rings)).toEqual(known);
  });
});

test("none of it is for a caller who isn't signed in", async () => {
  const { app, first } = await books();
  const refusal = { data: { code: "NOT_SIGNED_IN" } };
  const { source, rings: chapter } = first;
  await expect(app.t.query(api.estimates.start, { chapter })).rejects.toMatchObject(refusal);
  await expect(app.t.query(api.estimates.starts, { source })).rejects.toMatchObject(refusal);
  await expect(app.t.query(api.estimates.wholeBook, { source })).rejects.toMatchObject(refusal);
  await expect(app.t.query(api.estimates.findAgain, { chapter })).rejects.toMatchObject(refusal);
  await expect(app.t.query(api.estimates.readAgain, { chapter, stronger: false })).rejects.toMatchObject(refusal);
});
