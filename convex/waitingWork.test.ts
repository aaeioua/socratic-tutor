// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, finds, learnerApp as learnerWithBook, outline, parts } from "../tests/chapterBook";
import { FAKE_MODEL, fakeFetch } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest, Problem } from "./model";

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

type Job = "tutoring" | "concept_map" | "reading";

const SONNET = "claude-sonnet-5-6";
const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-6";
const HOUR = 60 * 60_000;

// Three Chapters of four pages. Each page has a formula, so that it has to be read.
const book = () =>
  makePdf(
    Array.from({ length: 12 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }]),
    { outline },
  );
const PAGE_READ = "A formula, $x^2 + y^2 = z^2$, and some words around it.";

/** The allowance of one model, or of all of them. */
const usedUp = (onlyModel?: true) => ({ message: "The allowance is used up.", until: Date.now() + 5 * HOUR, onlyModel });
type Refusal = Step & object;

/** Two Projects with the same book, and a model that can't answer for some of what it is asked. */
async function twoProjects() {
  const app = learnerWithBook();
  const first = await app.withBook(book());
  const second = await app.withBook(book());
  const requests: ModelRequest[] = [];
  const refusals = new Map<string, Refusal>();
  const conceptOf: ReturnType<typeof finds> = (request) => {
    const section = ["1.1 Definition of a group", "2.1 Definition of a ring", "3.1 Definition of a field"].find((one) => request.messages[0]!.text.includes(one));
    const found = finds([{ ...definition, name: section!, section: section! }]);
    return typeof found === "function" ? found(request) : found;
  };
  const warnings = new Map<string, Problem>();
  const misreads = new Set<string>();
  const answer = (request: ModelRequest): Step[] => {
    requests.push(request);
    const refusal = refusals.get(request.model);
    if (refusal) return [100, refusal];
    if (request.job === "reading" && misreads.has(request.model)) return [100, "I can't transcribe this page."];
    const nearLimit = warnings.get(request.model);
    return [...answered(request), ...(nearLimit ? [{ model: FAKE_MODEL, nearLimit }] : [])];
  };
  const answered = (request: ModelRequest): Step[] => {
    if (request.job !== "concept_map") return [100, PAGE_READ];
    if (!request.messages[0]!.text.includes('<page n="')) return [100, ...(parts(["one", "two"]) as Step[])];
    return [100, ...(typeof conceptOf === "function" ? conceptOf(request) : conceptOf)];
  };
  vi.stubGlobal("fetch", vi.fn(fakeFetch(answer)));
  return {
    ...app,
    first,
    second,
    requests,
    /** Has a model give no answer, for this reason. */
    refuse: (model: string, reason: Refusal) => void refusals.set(model, reason),
    /** Has a model say with each answer that other work should wait. */
    warn: (model: string, nearLimit: Problem) => void warnings.set(model, nearLimit),
    /** Has a model read every page badly. */
    misread: (model: string) => void misreads.add(model),
    answers: (model: string) => void refusals.delete(model),
    choose: (job: Job, model: string, project?: Id<"projects">) => app.learner.action(api.modelSettings.chooseModel, { project, job, model }),
    follow: (job: Job, project: Id<"projects">) => app.learner.mutation(api.modelSettings.follow, { project, job }),
    reading: (source: Id<"sources">) => app.learner.query(api.pages.reading, { source }),
    whole: (source: Id<"sources">) => app.learner.query(api.wholeBook.get, { source }),
    async readBook(source: Id<"sources">) {
      await app.learner.mutation(api.wholeBook.countPages, { source });
      await app.until(() => app.learner.query(api.wholeBook.get, { source }), ({ pages }) => pages.left !== undefined);
      await app.learner.mutation(api.wholeBook.readPages, { source });
    },
    findConcepts: (source: Id<"sources">) => app.learner.mutation(api.wholeBook.findConcepts, { source }),
    /** Lets some time pass, with enough real time for pages to be drawn. */
    async wait(time: number) {
      for (let i = 0; i < 20; i++) {
        await vi.advanceTimersByTimeAsync(time / 20);
        await new Promise((resolve) => void realTimeout(resolve, 10));
      }
    },
  };
}
const modelsOf = (requests: ModelRequest[]) => [...new Set(requests.map(({ model }) => model))];

describe("when one Project's model can't answer", () => {
  test("its pages wait and say why, and another Project's are read by its own model", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("reading", OPUS, first.project);
    const problem = usedUp(true);
    app.refuse(OPUS, problem);
    await app.readBook(first.source);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress?.problem !== undefined);

    await app.readBook(second.source);
    await app.until(() => app.whole(second.source), ({ pages }) => pages.left === 0 && pages.progress === null);
    expect((await app.whole(first.source)).pages.progress).toMatchObject({ done: 0, of: 12, problem });
    // The first Project's other pages weren't tried.
    expect(app.requests.filter(({ model }) => model === OPUS).length).toBeLessThanOrEqual(5);
    expect(app.requests.filter(({ model }) => model === HAIKU)).toHaveLength(12);
  });

  test("a whole book's Chapters wait, and another Project's go on", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("concept_map", OPUS, first.project);
    const problem = usedUp(true);
    app.refuse(OPUS, problem);
    await app.findConcepts(first.source);
    await app.findConcepts(second.source);
    await app.until(() => app.whole(second.source), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
    expect((await app.whole(first.source)).chapters.progress).toMatchObject({ done: 0, of: 3, problem });
    expect(app.requests.filter(({ model }) => model === OPUS)).toHaveLength(1);
  });

  test("a model that is nearly used up holds up only the work that it does", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("concept_map", OPUS, first.project);
    const nearLimit = { ...usedUp(true), message: "Nearly used up." };
    app.warn(OPUS, nearLimit);
    await app.findConcepts(first.source);
    await app.until(() => app.whole(first.source), ({ chapters }) => chapters.progress?.problem !== undefined);
    expect((await app.whole(first.source)).chapters.progress).toMatchObject({ done: 1, of: 3, problem: nearLimit });

    await app.findConcepts(second.source);
    await app.until(() => app.whole(second.source), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
    expect((await app.whole(first.source)).chapters.progress).toMatchObject({ done: 1, of: 3 });
  });

  test("a page isn't given up because another model answers for others", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("reading", OPUS, first.project);
    app.refuse(OPUS, { message: "Claude is busy.", onlyModel: true });
    await app.readBook(first.source);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress?.problem !== undefined);
    await app.readBook(second.source);
    await app.until(() => app.whole(second.source), ({ pages }) => pages.progress === null);
    await app.wait(3 * HOUR);
    expect(await app.reading(first.source)).toMatchObject({ mayHaveErrors: [] });

    app.answers(OPUS);
    await app.wait(7 * HOUR);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress === null);
    expect(await app.reading(first.source)).toMatchObject({ mayHaveErrors: [] });
  });
});

test("a problem of the whole provider holds up every Project, also one with another model", async () => {
  const app = await twoProjects();
  const { first, second } = app;
  await app.choose("reading", OPUS, first.project);
  const problem = usedUp();
  app.refuse(OPUS, problem);
  await app.readBook(first.source);
  await app.until(() => app.whole(first.source), ({ pages }) => pages.progress?.problem !== undefined);

  await app.readBook(second.source);
  await app.wait(HOUR);
  expect((await app.whole(second.source)).pages.progress).toMatchObject({ done: 0, of: 12, problem: { message: problem.message } });
  expect(modelsOf(app.requests)).toEqual([OPUS]);
});

describe("after a change of model", () => {
  test("pages that waited for the old one are read at once by the new one", async () => {
    const app = await twoProjects();
    const { first } = app;
    app.refuse(HAIKU, usedUp());
    await app.start(first.groups);
    await app.until(() => app.reading(first.source), ({ problem }) => problem !== undefined);
    // The others that were begun with it end too.
    await app.wait(10_000);

    app.requests.length = 0;
    const changedAt = Date.now();
    await app.choose("reading", OPUS, first.project);
    await app.until(() => app.reading(first.source), ({ progress }) => progress === null);
    expect(Date.now() - changedAt).toBeLessThan(HOUR);
    expect(app.requests.filter(({ job }) => job === "reading").map(({ model }) => model)).toEqual(Array(4).fill(OPUS));
  });

  test("of every Project, the Chapters of those that follow go on, and one with its own setting waits", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("concept_map", OPUS, first.project);
    app.refuse(OPUS, usedUp(true));
    app.refuse(SONNET, usedUp(true));
    await app.findConcepts(first.source);
    await app.findConcepts(second.source);
    for (const { source } of [first, second]) await app.until(() => app.whole(source), ({ chapters }) => chapters.progress?.problem !== undefined);

    await app.choose("concept_map", HAIKU);
    await app.until(() => app.whole(second.source), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
    expect((await app.whole(first.source)).chapters.progress).toMatchObject({ done: 0, of: 3, problem: usedUpAs(true) });

    // Now it follows them too.
    await app.follow("concept_map", first.project);
    await app.until(() => app.whole(first.source), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
    expect(app.requests.filter(({ model }) => model === OPUS)).toHaveLength(1);
  });

  test("a map for a goal is drafted at once by the new one", async () => {
    const app = await twoProjects();
    const { project } = app.first;
    app.refuse(SONNET, usedUp());
    await app.learner.mutation(api.goals.save, { project, goal: "Galois theory" });
    await app.learner.mutation(api.goals.addConcepts, { project });
    const draft = async () => (await app.learner.query(api.goals.get, { project })).draft;
    await app.until(draft, (draft) => draft?.state === "waiting");
    app.requests.length = 0;
    await app.choose("concept_map", OPUS, project);
    await app.until(async () => app.requests.length, (count) => count > 0);
    expect(modelsOf(app.requests)).toEqual([OPUS]);
  });

  test("what the old one was still asked is tried at once with the new one if it gets no answer", async () => {
    const app = await twoProjects();
    const { first } = app;
    app.refuse(SONNET, usedUp());
    await app.findConcepts(first.source);
    await app.until(async () => app.requests.length, (count) => count === 1);
    await app.choose("concept_map", OPUS, first.project);
    await app.until(() => app.whole(first.source), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
    expect(app.requests.filter(({ model }) => model === SONNET)).toHaveLength(1);
  });

  test.each([[true as const], [undefined]])("only its own Project's pages are tried, also if the other's were the ones that waited first (one model's problem: %s)", async (onlyModel) => {
    const app = await twoProjects();
    const { first, second } = app;
    app.refuse(HAIKU, usedUp(onlyModel));
    await app.readBook(first.source);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress?.problem !== undefined);
    await app.wait(10_000);
    await app.readBook(second.source);
    await app.wait(10_000);

    // The second Project was held up by the first alone.
    app.requests.length = 0;
    await app.choose("reading", OPUS, second.project);
    await app.until(() => app.whole(second.source), ({ pages }) => pages.progress === null);
    expect(modelsOf(app.requests)).toEqual([OPUS]);
    expect((await app.whole(first.source)).pages.progress).toMatchObject({ done: 0, of: 12, problem: { message: usedUp().message } });
  });

  test.each([[true as const], [undefined]])("those that it held up in another Project go on waiting (one model's problem: %s)", async (onlyModel) => {
    const app = await twoProjects();
    const { first, second } = app;
    app.refuse(HAIKU, usedUp(onlyModel));
    await app.readBook(first.source);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress?.problem !== undefined);
    await app.wait(10_000);
    await app.readBook(second.source);
    await app.wait(10_000);

    app.requests.length = 0;
    await app.choose("reading", OPUS, first.project);
    await app.until(() => app.whole(first.source), ({ pages }) => pages.progress === null);
    expect(modelsOf(app.requests)).toEqual([OPUS]);
    expect((await app.whole(second.source)).pages.progress).toMatchObject({ done: 0, of: 12, problem: { message: usedUp().message } });
  });

  test("a page that the old one read badly gets two tries by the new one", async () => {
    const app = await twoProjects();
    const { first } = app;
    app.misread(HAIKU);
    app.misread(OPUS);
    await app.start(first.groups);
    await app.until(async () => app.requests.filter(({ job }) => job === "reading").length, (count) => count === 1);
    await app.choose("reading", OPUS, first.project);
    await app.until(() => app.reading(first.source), ({ progress }) => progress === null);
    expect((await app.reading(first.source)).mayHaveErrors).toHaveLength(4);
    expect(app.requests.filter(({ model }) => model === OPUS)).toHaveLength(8);
  });

  test("a change of effort alone tries nothing again, in no Project", async () => {
    const app = await twoProjects();
    const { first, second } = app;
    await app.choose("concept_map", OPUS, second.project);
    app.refuse(SONNET, usedUp());
    await app.findConcepts(first.source);
    await app.until(() => app.whole(first.source), ({ chapters }) => chapters.progress?.problem !== undefined);
    await app.findConcepts(second.source);
    await app.learner.mutation(api.modelSettings.chooseEffort, { project: first.project, job: "concept_map", effort: "max" });
    await app.wait(HOUR);
    expect(app.requests).toHaveLength(1);
  });
});

/** The same reason, whenever it was given. */
const usedUpAs = (onlyModel?: true) => ({ message: usedUp(onlyModel).message, onlyModel });
