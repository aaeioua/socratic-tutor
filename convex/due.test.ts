// From an answer to the mark on the Concept, by a clock that the test moves.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerWithQuestion } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Kind } from "./policy";
import { dayIn, nextReview, startOfDay } from "./reviewDates";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ON_FIRST = asks(1, "Is A3 normal in S3?", "Yes.");
const ON_SECOND = asks(2, "Is a kernel normal?", "Always.");
const reply = (kind: Kind, asked = ""): Step[] => [judged(kind), "The reply.", asked];

/** A Learner in this time zone who mastered the Concept with a pass on the 1st, the 2nd and the 3rd of January 2027, at noon UTC. */
async function learnerWhoMastered(timeZone = "Europe/Berlin") {
  const comesOn = (time: string) => vi.setSystemTime(new Date(time));
  comesOn("2027-01-01T12:00Z");
  const app = await learnerWithQuestion({ lead: "tutor" });
  const report = async (timeZone: string) => {
    await app.learner.mutation(api.settings.reportTimeZone, { timeZone });
    await app.t.finishAllScheduledFunctions(vi.runAllTimers);
  };
  await report(timeZone);
  await app.says("Yes.", reply("right", ON_SECOND));
  comesOn("2027-01-02T12:00Z");
  await app.says("Always.", reply("right", ON_FIRST));
  comesOn("2027-01-03T12:00Z");
  await app.says("Yes, its index is 2.", reply("right"));

  /** What the page shows of the Concept on a day of its calendar. */
  const shown = async (day = new Date().toISOString().slice(0, 10)) => {
    const [concept] = await app.learner.query(api.concepts.list, { project: app.project });
    const next = nextReview(concept!.reviewDates, dayIn("UTC")(Date.parse(day)));
    return [concept!.status, typeof next === "number" ? new Date(startOfDay(next)).toISOString().slice(0, 10) : next];
  };
  return { ...app, comesOn, report, shown };
}

test("a mastered Concept is Due from the first day on which one of its Parts is, and stays mastered", async () => {
  const app = await learnerWhoMastered();
  // The second Part was passed on the 2nd, and the first one on the 3rd.
  expect(await app.shown()).toEqual(["mastered", "2027-01-09"]);
  expect(await app.shown("2027-01-08")).toEqual(["mastered", "2027-01-09"]);
  expect(await app.shown("2027-01-09")).toEqual(["mastered", "due"]);
  expect(await app.shown("2028-01-09")).toEqual(["mastered", "due"]);
});

test("answers in an ordinary Thread move the dates", async () => {
  const app = await learnerWhoMastered();
  app.comesOn("2027-01-12T12:00Z");
  await app.says("Ask me about kernels", reply("other", ON_SECOND));
  await app.says("Hm, partly.", reply("partial", ON_SECOND));
  expect(await app.shown()).toEqual(["mastered", "due"]);

  // After a hint it isn't counted either, so a fresh question follows.
  await app.says("Always.", reply("right", asks(2, "What does a kernel hold?", "What goes to e.")));
  await app.says("What goes to e.", reply("right", ON_FIRST));
  // The first Part is still Due.
  expect(await app.shown()).toEqual(["mastered", "due"]);
  await app.says("Yes.", reply("right"));
  expect(await app.shown()).toEqual(["mastered", "2027-02-11"]);
});

test("a missed Part can be reviewed until it is passed, and its Concept is learning", async () => {
  const app = await learnerWhoMastered();
  app.comesOn("2027-01-05T12:00Z");
  await app.says("Ask me about kernels", reply("other", ON_SECOND));
  await app.says("Never.", reply("wrong", ON_SECOND));
  expect(await app.shown()).toEqual(["learning", "missed"]);
  // The other Part's own day.
  expect(await app.shown("2027-01-10")).toEqual(["learning", "due"]);

  await app.says("What goes to e.", reply("right", asks(2, "Is it a subgroup?", "Yes.")));
  await app.says("Yes, always.", reply("right"));
  expect(await app.shown()).toEqual(["mastered", "2027-01-10"]);
});

test("a withdrawn result is as if it had never been", async () => {
  const app = await learnerWhoMastered();
  const before = await app.shown();
  app.comesOn("2027-01-05T12:00Z");
  await app.says("Ask me about kernels", reply("other", ON_SECOND));
  await app.says("Always.", reply("wrong"));
  expect(await app.shown()).toEqual(["learning", "missed"]);

  await app.says("But that is right.", [judged("pushback", { misjudged: true }), "You are right."]);
  expect(await app.shown()).toEqual(before);
});

test("the Learner's own word sets the dates, and clears them", async () => {
  const app = await learnerWhoMastered();
  const { _id: concept } = await app.concept();
  await app.learner.mutation(api.learnerModel.correct, { concept, says: "i_know_this" });
  expect(await app.shown()).toEqual(["mastered", "2027-04-03"]);
  await app.learner.mutation(api.learnerModel.correct, { concept, says: "i_dont_know_this" });
  expect(await app.shown("2028-01-01")).toEqual(["not_started", undefined]);
});

test("after a change of time zone, the dates follow the new one", async () => {
  const app = await learnerWhoMastered("Europe/Berlin");
  expect((await app.shown())[1]).toBe("2027-01-09");
  // There it was one in the morning of the next day.
  await app.report("Pacific/Auckland");
  expect((await app.shown())[1]).toBe("2027-01-10");
});

test("a time zone that isn't one is refused, and the last one stays", async () => {
  const app = await learnerWhoMastered("Pacific/Auckland");
  await expect(app.report("Mars/Olympus")).rejects.toThrow("isn't a time zone");
  expect((await app.shown())[1]).toBe("2027-01-10");
});

test("a Concept mastered before the app kept dates gets them when it starts", async () => {
  const app = await learnerWhoMastered();
  const before = await app.shown();
  await app.t.run(async (ctx) => {
    for (const { _id } of await ctx.db.query("concepts").collect()) await ctx.db.patch(_id, { reviewDates: undefined });
  });
  expect((await app.shown())[1]).toBeUndefined();

  await app.t.mutation(internal.learnerModel.rebuild, {});
  expect(await app.shown()).toEqual(before);
});
