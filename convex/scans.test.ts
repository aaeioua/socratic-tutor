// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import type { FunctionReturnType } from "convex/server";
import fs from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { makePdf, prose } from "../tests/pdf";
import { groupPages, languageFile, makeScan, newLanguagesFolder } from "../tests/scan";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest } from "./model";
import schema from "./schema";

// The reasons why a language didn't come go to the log.
vi.spyOn(console, "error").mockImplementation(() => undefined);
// Reading takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout, performance } = globalThis;
const PATIENCE = 15_000;

let folder: string;
beforeEach(() => {
  vi.useFakeTimers();
  folder = newLanguagesFolder();
  vi.stubEnv("LANGUAGES_FOLDER", folder);
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(folder, { recursive: true });
});

type Listed = FunctionReturnType<typeof api.sources.list>[number];

function learnerApp() {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  /** The languages that were downloaded, and whether they can be. */
  const internet = { asked: [] as string[], isThere: true };
  const answers = { scriptFor: (_: ModelRequest): Step[] => ['{"entries": []}'] };
  const model = fakeFetch((request) => answers.scriptFor(request));
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    const language = /(\w+)\.traineddata$/.exec(address)?.[1];
    if (!language) return await model(address, init);
    internet.asked.push(language);
    if (!internet.isThere) throw new TypeError("fetch failed");
    return new Response(new Uint8Array(languageFile("deu")));
  });
  const upload = (bytes: Uint8Array<ArrayBuffer>) => t.run((ctx) => ctx.storage.store(new Blob([bytes])));

  const app = {
    t,
    learner,
    internet,
    answers,
    upload,
    async start(bytes: Uint8Array<ArrayBuffer>) {
      return await learner.mutation(api.projects.create, { file: await upload(bytes), fileName: "Scan.pdf" });
    },
    /** The only Source of the Project, once it is so. */
    async until(project: Id<"projects">, isSo: (source: Listed) => boolean) {
      const giveUp = performance.now() + PATIENCE;
      while (performance.now() < giveUp) {
        const source = await app.source(project);
        if (isSo(source)) return source;
        await vi.advanceTimersByTimeAsync(20);
        await new Promise((resolve) => void realTimeout(resolve, 1));
      }
      throw new Error(`It is still ${JSON.stringify(await app.source(project))}.`);
    },
    async source(project: Id<"projects">): Promise<Listed> {
      return (await learner.query(api.sources.list, { project }))[0]!;
    },
    ended: (project: Id<"projects">) => app.until(project, ({ status }) => status === "ready" || status === "failed"),
    text: async (source: Id<"sources">, n: number) => (await learner.query(api.pages.text, { source, n }))?.text,
    chapters: (source: Id<"sources">) => learner.query(api.chapters.list, { source }),
  };
  return app;
}

test("a scan without a text layer is read in English by itself", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(3)));

  const reading = await app.until(project, ({ scan }) => scan !== undefined);
  expect(reading).toMatchObject({ status: "reading", scan: { languages: ["eng"] } });
  expect(await app.ended(project)).toMatchObject({ status: "ready", pageCount: 3, pagesRead: 3 });

  expect(await app.text(source, 2)).toContain("This is the second page about cosets");
  expect(await app.learner.query(api.pages.printedOn, { source, n: 3 })).toBe("127");
  expect(await app.learner.query(api.pages.find, { source, printed: "126" })).toBe(2);
  expect(app.internet.asked).toEqual([]);
}, 30_000);

test("a Citation on a scan shows its line", async () => {
  const app = learnerApp();
  const pages = groupPages(2);
  const { project, source } = await app.start(await makeScan(pages));
  await app.ended(project);

  // OCR has it in one piece or several, which all stand on the same line.
  const boxes = await app.learner.query(api.pages.highlight, {
    source,
    n: 2,
    words: "the second page about cosets",
  });

  const cited = pages[1]!.find(({ text }) => text.includes("second page"))!;
  expect(boxes).not.toEqual([]);
  for (const { x, y, width, height } of boxes) {
    expect(x).toBeGreaterThan(cited.x - 5);
    expect(width).toBeGreaterThan(5);
    expect(y).toBeLessThan(cited.y);
    expect(y + height).toBeGreaterThan(cited.y - 2);
  }
}, 30_000);

test("large letters on a scan, such as a formula's, don't pass for a heading", async () => {
  const app = learnerApp();
  const [first, second] = groupPages(2);
  const formula = { text: "then f of ab is", x: 200, y: 260, size: 20 };
  const { project, source } = await app.start(await makeScan([first!, [...second!, formula]]));
  await app.ended(project);

  const text = await app.text(source, 2);
  expect(text).toContain("then f of ab is");
  expect(text).not.toContain("#");
}, 30_000);

test("after a restart, a scan goes on from the pages that are done", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(20)));
  const { pagesRead: done } = await app.until(project, ({ scan, pagesRead = 0 }) => scan !== undefined && pagesRead > 0);
  expect(done).toBeLessThan(20);

  await app.t.action(internal.carryOn.halt);
  await app.t.mutation(internal.carryOn.start);

  const seen: (number | undefined)[] = [];
  await app.until(project, ({ status, pagesRead }) => {
    seen.push(pagesRead);
    return status === "ready";
  });
  expect(Math.min(...seen.map((count) => count ?? 0))).toBe(done);
  expect(await app.text(source, 1)).toContain("This is the first page about cosets");
  expect(await app.text(source, 20)).toContain("This is the tenth page about cosets");
  expect(await app.learner.query(api.pages.printedOn, { source, n: 20 })).toBe("144");
}, 60_000);

test("a restart once every page is done, but not their printed numbers, loses nothing", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(8)));
  await app.until(project, ({ scan, pagesRead }) => scan !== undefined && pagesRead === 8);
  expect((await app.source(project)).status).toBe("reading");

  await app.t.action(internal.carryOn.halt);
  await app.t.mutation(internal.carryOn.start);

  expect(await app.ended(project)).toMatchObject({ status: "ready", pagesRead: 8 });
  expect(await app.learner.query(api.pages.printedOn, { source, n: 8 })).toBe("132");
}, 30_000);

test("a scan that takes longer than one action may is read to its end", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(20)));
  await app.until(project, ({ scan, pagesRead = 0 }) => scan !== undefined && pagesRead > 0);

  vi.setSystemTime(Date.now() + 11 * 60_000);

  expect(await app.ended(project)).toMatchObject({ status: "ready", pagesRead: 20 });
  expect(await app.text(source, 20)).toContain("This is the tenth page about cosets");
}, 60_000);

test("a scan is read again in another language, which is downloaded once", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(2, "german")));
  await app.ended(project);
  expect(await app.text(source, 1)).not.toContain("Verknüpfung");

  await app.learner.mutation(api.scans.readIn, { source, languages: ["deu"] });
  await app.until(project, ({ scan }) => scan?.languages[0] === "deu");
  expect(await app.ended(project)).toMatchObject({ status: "ready", pageCount: 2, scan: { languages: ["deu"] } });
  expect(await app.text(source, 1)).toContain("Verknüpfung");
  expect(await app.learner.query(api.scans.get, { source })).toEqual({ canChange: true });

  await app.learner.mutation(api.scans.readIn, { source, languages: ["eng", "deu"] });
  await app.until(project, ({ scan }) => scan?.languages.length === 2);
  expect(await app.ended(project)).toMatchObject({ status: "ready", scan: { languages: ["eng", "deu"] } });
  expect(await app.text(source, 2)).toContain("Verknüpfung");
  expect(app.internet.asked).toEqual(["deu"]);
}, 60_000);

test("a language that can't be downloaded leaves everything as it is", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(2)));
  await app.ended(project);
  await vi.waitFor(async () => expect((await app.chapters(source)).state).toBe("found"));
  const before = [await app.source(project), await app.text(source, 1), await app.chapters(source)];
  app.internet.isThere = false;

  await app.learner.mutation(api.scans.readIn, { source, languages: ["deu"] });
  const get = () => app.learner.query(api.scans.get, { source });
  await vi.waitFor(async () => {
    expect((await get()).asked).toMatchObject({ languages: ["deu"], problem: expect.stringMatching(/German couldn't be downloaded/) });
  });
  expect([await app.source(project), await app.text(source, 1), await app.chapters(source)]).toEqual(before);
  expect(fs.readdirSync(folder)).toEqual(["eng.traineddata"]);

  app.internet.isThere = true;
  await app.learner.mutation(api.scans.readIn, { source, languages: ["deu"] });
  await app.until(project, ({ scan }) => scan?.languages[0] === "deu");
  expect(await app.ended(project)).toMatchObject({ status: "ready" });
}, 60_000);

test("the language can be changed while the scan is still being read", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(20, "german")));
  await app.until(project, ({ scan, pagesRead = 0 }) => scan !== undefined && pagesRead > 0);

  await app.learner.mutation(api.scans.readIn, { source, languages: ["deu"] });
  await app.until(project, ({ scan }) => scan?.languages[0] === "deu");

  expect(await app.ended(project)).toMatchObject({ status: "ready", pagesRead: 20 });
  expect(await app.text(source, 1)).toContain("Verknüpfung");
}, 60_000);

test("once a Chapter has been started, a scan keeps its text", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(await makeScan(groupPages(2)));
  await app.ended(project);
  await vi.waitFor(async () => expect((await app.chapters(source)).state).toBe("found"));
  const [chapter] = (await app.chapters(source)).chapters;
  await app.learner.mutation(api.chapters.start, { chapter: chapter!._id });

  expect(await app.learner.query(api.scans.get, { source })).toEqual({ canChange: false });
  const again = app.learner.mutation(api.scans.readIn, { source, languages: ["deu"] });
  await expect(again).rejects.toMatchObject({ data: { code: "ALREADY_STARTED" } });
}, 30_000);

test("a scan with hardly any text says so, and can be read in another language", async () => {
  const app = learnerApp();
  // A thin line on each page, and a page number.
  const { project, source } = await app.start(await makeScan([1, 2, 3].map((n) => [{ text: String(n), x: 300, y: 700 }])));

  expect(await app.ended(project)).toMatchObject({
    status: "failed",
    problem: expect.stringMatching(/hardly any text .* in English\. .*better scan/),
    scan: { languages: ["eng"] },
  });
  expect(await app.text(source, 1)).toBeUndefined();
  expect(await app.learner.query(api.scans.get, { source })).toEqual({ canChange: true });
}, 30_000);

test("a scan that an earlier version refused is read with Try again", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(makePdf([prose(["Some", "text."])]));
  await app.ended(project);
  const file = await app.upload(await makeScan(groupPages(2)));
  await app.t.run(async (ctx) => {
    const problem = "This is a scan without a text layer: its pages are only pictures. The app can't read those yet.";
    await ctx.db.patch(source, { file, status: "failed", problem });
  });

  await app.learner.mutation(api.sources.tryAgain, { source });

  expect(await app.ended(project)).toMatchObject({ status: "ready", scan: { languages: ["eng"] } });
  expect(await app.text(source, 1)).toContain("This is the first page about cosets");
}, 30_000);

test("only a scan can be read in other languages, in ones that there are, and by its owner", async () => {
  const app = learnerApp();
  const { project, source } = await app.start(makePdf([prose(["Some", "text."])]));
  await app.ended(project);
  const readIn = (languages: string[], as = app.learner) => as.mutation(api.scans.readIn, { source, languages });
  await expect(readIn(["deu"])).rejects.toMatchObject({ data: { code: "NOT_A_SCAN" } });

  await app.t.run((ctx) => ctx.db.patch(source, { scan: { languages: ["eng"] } }));
  for (const wrong of [[], ["../eng"], ["toString"], ["deu", "fra", "ita", "spa", "por"]]) {
    await expect(readIn(wrong)).rejects.toMatchObject({ data: { code: "NO_LANGUAGE" } });
  }
  const other = app.t.withIdentity({ subject: "someone else" });
  await expect(readIn(["deu"], other)).rejects.toMatchObject({ data: { code: "NO_SOURCE" } });
  await expect(other.query(api.scans.get, { source })).rejects.toMatchObject({ data: { code: "NO_SOURCE" } });
});
