// The Learner chooses which of several Sources a Concept is taught from.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, OPENING, PAGES, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { Kind } from "./policy";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const reply = (kind: Kind, text = "The reply.", asked = ""): Step[] => [judged(kind), text, asked];
const FIRST = PAGES[0]!.text;
const OTHER = "In Hungerford, a subgroup is normal if conjugation keeps it.";

/** A Concept that a Chapter of another Source was matched to, which was started later. */
async function start() {
  const app = await learnerInThread();
  const concept = (await app.concept())._id;
  const other = await app.addSource("Hungerford");
  await app.addPages([{ n: 40, printed: "126", text: OTHER }], other);
  await app.t.run(async (ctx) => {
    const about = { n: 3, title: "Normality", kind: "chapter" as const, firstPage: 40, lastPage: 40, first: "126", last: "126" };
    const chapter = await ctx.db.insert("chapters", { owner: "learner", source: other, ...about, conceptsFound: true });
    const { quotes } = (await ctx.db.get(concept))!;
    const quote = { source: other, chapter, page: 40, words: "conjugation keeps it", pages: [40] };
    await ctx.db.patch(concept, { quotes: [...quotes, quote], taughtFrom: other });
  });
  return {
    app,
    concept,
    other,
    async choose(source: Id<"sources">, of = concept) {
      await seconds(1);
      await app.learner.mutation(api.taughtFrom.choose, { concept: of, source });
      await seconds(1);
    },
    /** What the details offer: each Source, whether it is taught from, and whether the Learner chose it. */
    async offered(of = concept) {
      const sources = await app.learner.query(api.taughtFrom.get, { concept: of });
      return sources.map(({ name, isUsed, isChosen }) => [name, isUsed, isChosen]);
    },
    /** Talks on until the model is started again from a shortened text, and returns all that it was sent then. */
    async untilShortened() {
      const texts: string[] = [];
      for (let i = 0; i < 40; i++) {
        await app.says("Go on.", reply("other", "So it goes. ".repeat(750)));
        texts.push(app.requests.at(-1)!.messages.map(({ text }) => text).join("\n"));
        if (texts.length > 1 && texts.at(-1)!.length < texts.at(-2)!.length) return texts.at(-1)!;
      }
      throw new Error("The Thread was never shortened.");
    },
    lastSent: () => app.requests.at(-1)!.messages.at(-1)!.text,
  };
}

test("the tutor gets the chosen Source's pages with the next message, once, and the open question stays open", async () => {
  const { app, other, choose, offered, lastSent } = await start();
  expect(await offered()).toEqual([["Judson", false, false], ["Hungerford", true, false]]);
  await app.says("Hi", OPENING);
  expect(lastSent()).toContain(OTHER);
  expect(lastSent()).not.toContain(FIRST);

  await choose(app.source);
  expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false]]);
  expect(await app.isAsking()).toBe(true);
  await app.says("Yes.", reply("right", "Right.", asks(2, "Why are kernels normal?")));
  expect(lastSent()).toContain(FIRST);
  expect(lastSent()).not.toContain(OTHER);
  expect(await app.outcomes()).toEqual([["right", "pass"]]);

  await app.says("Because.", reply("right"));
  expect(lastSent()).not.toContain(FIRST);
  await choose(other);
  await app.says("Go on.", reply("other"));
  expect(lastSent()).toContain(OTHER);
});

test("the choice holds in every Thread on the Concept, also in one that was shortened", async () => {
  const { app, concept, choose, lastSent, untilShortened } = await start();
  await app.says("Hi", OPENING);
  const first = app.thread;
  app.thread = await app.learner.mutation(api.threads.workOn, { concept });
  await app.says("Hi", OPENING);
  const second = app.thread;
  await untilShortened();

  await choose(app.source);
  for (const thread of [first, second]) {
    app.thread = thread;
    await app.says("Go on.", reply("other"));
    expect(lastSent()).toContain(FIRST);
    await app.says("Go on.", reply("other"));
    expect(lastSent()).not.toContain(FIRST);
  }
  app.thread = await app.learner.mutation(api.threads.workOn, { concept });
  await app.says("Hi", OPENING);
  expect(lastSent()).toContain(FIRST);
  expect(lastSent()).not.toContain(OTHER);
});

test("a Thread that is shortened after the choice keeps the chosen Source's pages, and not the others", async () => {
  const { app, choose, untilShortened } = await start();
  await app.says("Hi", OPENING);
  await choose(app.source);
  const text = await untilShortened();
  expect(text.split(FIRST)).toHaveLength(2);
  expect(text).not.toContain(OTHER);
});

test("the other Source is still found by a lookup, and each Citation is to its own book", async () => {
  const { app, other, choose, lastSent } = await start();
  await app.says("Hi", OPENING);
  await choose(app.source);
  await app.says(
    "And the other book?",
    [finds({ search: ["conjugation keeps"] })],
    reply("other", 'One [S1 p. 126 "normal if its cosets agree"]. Two [S2 p. 126 "normal if conjugation keeps it"].'),
  );
  expect(lastSent()).toContain(`<passage source="S2" page="126">\n${OTHER}`);
  expect((await app.read()).at(-1)!.citations).toMatchObject([
    { source: app.source, page: 138, found: true },
    { source: other, page: 40, found: true },
  ]);

  // Both have a page 126. Without a tag, it is the one of the book that is used.
  await app.says("Page 126?", [finds({ pages: [126] })], reply("other"));
  expect(lastSent()).toContain(FIRST);
  expect(lastSent()).not.toContain(OTHER);
});

test("an edited message brings the chosen Source's pages, and the one after it doesn't bring them again", async () => {
  const { app, choose, lastSent } = await start();
  await app.says("Hi", OPENING);
  await choose(app.source);
  app.willAnswer(OPENING);
  const [message] = await app.read();
  await app.learner.mutation(api.messages.edit, { message: message!._id, text: "Hello" });
  await app.replyEnds();
  expect(lastSent()).toContain(FIRST);
  await app.says("Go on.", reply("other"));
  expect(lastSent()).not.toContain(FIRST);
});

test("a Thread that comes back to the Concept after the choice gets the chosen Source's pages", async () => {
  const { app, choose, lastSent } = await start();
  await app.addConcept("Rings", [{ n: 200, printed: "188", text: "A ring has two operations." }]);
  await app.says("Hi", OPENING);
  await app.says("Rings.", [finds({ concept: "Rings" })], reply("other"));
  await choose(app.source);
  await app.says("Back.", [finds({ concept: "Normal subgroup" })], reply("other"));
  expect(lastSent()).toContain(FIRST);
  expect(lastSent()).not.toContain(OTHER);
});

test("with one Source there is nothing to choose", async () => {
  const app = await learnerInThread();
  const concept = (await app.concept())._id;
  expect(await app.learner.query(api.taughtFrom.get, { concept })).toEqual([]);
  const other = await app.addSource("Hungerford");
  await expect(app.learner.mutation(api.taughtFrom.choose, { concept, source: other })).rejects.toMatchObject({ data: { code: "NOT_TAUGHT_THERE" } });
});

test("another owner can neither see nor choose the Source", async () => {
  const { app, concept, other } = await start();
  const stranger = app.t.withIdentity({ subject: "other" });
  await expect(stranger.query(api.taughtFrom.get, { concept })).rejects.toMatchObject({ data: { code: "NO_CONCEPT" } });
  await expect(stranger.mutation(api.taughtFrom.choose, { concept, source: other })).rejects.toMatchObject({ data: { code: "NO_CONCEPT" } });
  await expect(app.t.mutation(api.taughtFrom.choose, { concept, source: other })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
});

describe("a Concept that is merged or split", () => {
  /** With a Concept that only a third book teaches. */
  async function withThird() {
    const all = await start();
    const { app } = all;
    const third = await app.addSource("Lang");
    const rings = await app.addConcept("Rings", [{ n: 7, printed: "7", text: "A ring has two operations." }], third);
    const does = async (edit: Promise<unknown>) => {
      await edit;
      await seconds(1);
    };
    return {
      ...all,
      third,
      merge: (concept = all.concept, other = rings) => does(app.learner.mutation(api.conceptEdits.merge, { concept, other, pairs: [] })),
      async undo(concept = all.concept) {
        const { lastEdit } = await app.learner.query(api.learnerModel.get, { concept });
        await does(app.learner.mutation(api.conceptEdits.undo, { concept, edit: lastEdit!._id }));
      },
    };
  }

  test("is taught from the chosen Source and that of what is merged into it later, until one is chosen again", async () => {
    const { app, choose, merge, offered, lastSent } = await withThird();
    await choose(app.source);
    await merge();
    expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false], ["Lang", true, false]]);
    await choose(app.source);
    expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false], ["Lang", false, false]]);
    await app.says("Hi", OPENING);
    expect(lastSent()).toContain(FIRST);
    expect(lastSent()).not.toContain("A ring has two operations.");
  });

  test("goes back to its own Source when an undone merge takes the chosen one away, also in its Threads", async () => {
    const { app, third, choose, merge, undo, offered, lastSent } = await withThird();
    await merge();
    await choose(third);
    await app.says("Hi", OPENING);
    expect(lastSent()).toContain("A ring has two operations.");
    expect(lastSent()).not.toContain(OTHER);
    await undo();
    expect(await offered()).toEqual([["Judson", false, false], ["Hungerford", true, false]]);
    await app.says("Yes.", reply("right"));
    expect(lastSent()).toContain(OTHER);
  });

  test("has the Learner's earlier choice back when the later one goes with an undone merge", async () => {
    const { app, third, choose, merge, undo, offered, lastSent } = await withThird();
    await choose(app.source);
    await merge();
    await choose(third);
    await app.says("Hi", OPENING);
    await undo();
    expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false]]);
    await app.says("Yes.", reply("right"));
    expect(lastSent()).toContain(FIRST);
  });

  test("sends a half its own pages if an edited message brought only those that the whole has now", async () => {
    const { app, concept, choose, lastSent } = await withThird();
    await app.says("Hi", OPENING);
    const half = await app.learner.mutation(api.conceptEdits.split, { concept, moved: ["part-b"], name: "Kernels" });
    await choose(app.source);
    app.willAnswer(OPENING);
    await app.learner.mutation(api.messages.edit, { message: (await app.read())[0]!._id, text: "Hello" });
    await app.replyEnds();
    await app.learner.mutation(api.threads.workOn, { concept: half, thread: app.thread });
    await app.says("On.", reply("other"));
    expect(lastSent()).toContain(OTHER);
  });

  test("gives both halves of a split the choice, which each can change, and has the whole's after an undo", async () => {
    const { app, concept, other, choose, undo, offered, lastSent } = await withThird();
    await choose(app.source);
    await app.says("Hi", OPENING);
    const half = await app.learner.mutation(api.conceptEdits.split, { concept, moved: ["part-b"], name: "Kernels" });
    expect(await offered(half)).toEqual([["Judson", true, true], ["Hungerford", false, false]]);
    // The Thread has these pages already, and they are the half's too.
    await app.learner.mutation(api.threads.workOn, { concept: half, thread: app.thread });
    await app.says("On.", reply("other"));
    expect(lastSent()).not.toContain(FIRST);

    await choose(other, half);
    expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false]]);
    await app.says("On.", reply("other"));
    expect(lastSent()).toContain(OTHER);
    await undo();
    expect(await offered()).toEqual([["Judson", true, true], ["Hungerford", false, false]]);
  });
});
