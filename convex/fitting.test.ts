// The estimate fitted to the Learner's own answers: when that is done, to which of them, and what it changes.
// The fit itself has direct tests in fit.test.ts.
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { withConcepts } from "../tests/conceptMap";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, seconds } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Kind } from "./policy";
import { dayIn } from "./reviewDates";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// What fit.py on prototype/mastery-rules makes of ten Concepts with one pass each. Then the estimate after a pass
// on a new Concept, after a second pass on one of the ten, and after a pass on a new one that another model judged.
const NEW_PASS = 0.5862444058323704;
const SECOND_PASS = 0.8401827892074827;
const NEW_JUDGE_PASS = 0.6476364631949485;

const reply = (kind: Kind, ...rest: Step[]): Step[] => [judged(kind), "The reply.", ...rest];
const names = (count: number, letter = "C") => Array.from({ length: count }, (_, i) => `${letter}${i + 1}`);

/** A Learner with these Concepts, who answers questions on them. */
async function learnerWith(concepts: string[], options?: Parameters<typeof learnerInThread>[0]) {
  const app = await learnerInThread(options);
  const map = await withConcepts(app, ...concepts);
  let asked = 0;
  const question = (part: number) => asks(part, `Question ${++asked}?`);
  const learner = {
    app,
    map,
    state: () => app.learner.action(api.fitting.state),
    inUse: () => app.learner.query(api.fitting.inUse, {}),
    /** Changes the choice, and waits for the fit that this may bring. */
    async change(to: FunctionArgs<typeof api.fitting.change>) {
      await app.learner.mutation(api.fitting.change, to);
      await seconds(1);
    },
    /** Is asked a question on a Part of a Concept, in a Thread of its own. */
    async asked(name: string, part = 1) {
      app.thread = await app.learner.mutation(api.threads.workOn, { concept: map.idOf(name) });
      await app.says("Go on.", reply("other", question(part)));
    },
    /** Answers one question on it for each of these. On one Part alone, no number of passes masters it. */
    async answers(name: string, ...kinds: Kind[]) {
      await learner.asked(name);
      for (const kind of kinds) await app.says("So.", reply(kind, question(1)));
      await seconds(1);
    },
    async masters(name: string) {
      await learner.asked(name);
      for (const part of [2, 1]) await app.says("So.", reply("right", question(part)));
      await app.says("So.", reply("right", question(1)));
      expect((await map.record(name)).status).toBe("mastered");
    },
    /** What is known of every Concept. */
    all: async () => ({ list: await map.list(), records: await Promise.all(concepts.map(map.record)) }),
    /** Has the app do what it does each time it starts. */
    async startsAgain() {
      await app.t.mutation(internal.carryOn.start, {});
      await app.t.mutation(internal.learnerModel.rebuild, {});
      await app.t.finishAllScheduledFunctions(vi.runAllTimers);
    },
  };
  return learner;
}

/** The same once a first fit was made, to one pass on each of ten Concepts. */
async function learnerWithFit(more: string[] = [], options?: Parameters<typeof learnerInThread>[0]) {
  const learner = await learnerWith([...names(10), ...more], options);
  for (const name of names(10)) await learner.answers(name, "right");
  expect(await learner.state()).toMatchObject({ answers: 10 });
  return learner;
}

// For those with dozens of replies, or a whole year. They take a second or two, and several times that on a busy computer.
const LONG = 30_000;

describe("when it is fitted", () => {
  test("the first time is when ten Concepts have a counted answer, however many answers the others have", async () => {
    const { answers, state } = await learnerWith(names(10));
    expect(await state()).toEqual({ needs: 10 });
    await answers("C1", ...Array<Kind>(12).fill("right"));
    for (const name of names(9).slice(1)) await answers(name, "wrong");
    expect(await state()).toEqual({ needs: 1 });

    vi.setSystemTime(new Date("2027-02-03T12:00Z"));
    await answers("C10", "right");

    const { answers: count, at } = (await state()) as { answers: number; at: number };
    expect(count).toBe(21);
    expect(dayIn("UTC")(at)).toBe(dayIn("UTC")(Date.parse("2027-02-03")));
  }, LONG);

  test("after that it is with every 25 further counted answers", async () => {
    const { answers, state } = await learnerWithFit();
    await answers("C1", ...Array<Kind>(12).fill("right"), "partial");
    await answers("C2", ...Array<Kind>(12).fill("right"));
    expect(await state()).toMatchObject({ answers: 10 });
    await answers("C3", "right");
    expect(await state()).toMatchObject({ answers: 35 });

    await answers("C4", ...Array<Kind>(24).fill("right"));
    expect(await state()).toMatchObject({ answers: 35 });
    await answers("C5", "right");
    expect(await state()).toMatchObject({ answers: 60 });
  }, LONG);

  test("an answer whose reply was still being written during a fit counts towards the next", async () => {
    const { app, answers, asked, state } = await learnerWith([...names(10), "Slow"]);
    for (const name of names(9)) await answers(name, "right");
    await asked("Slow");
    app.willAnswer([judged("right"), 20_000, "The reply."]);
    await app.send("So.");
    await seconds(1);
    await answers("C10", "right");
    expect(await state()).toMatchObject({ answers: 10 });
    await seconds(30);

    await answers("C1", ...Array<Kind>(23).fill("right"));
    expect(await state()).toMatchObject({ answers: 10 });
    await answers("C1", "right");
    expect(await state()).toMatchObject({ answers: 35 });
  }, LONG);

  test("answers in every Project count together", async () => {
    const learner = await learnerWith(names(9));
    for (const name of names(9)) await learner.answers(name, "right");
    const { app } = learner;
    const thread = await app.t.run(async ({ db }) => {
      const project = await db.insert("projects", { owner: "learner", name: "Topology" });
      const { _id, _creationTime, outcomes: _, ...concept } = (await db.query("concepts").first())!;
      const parts = [{ id: "other", text: "what is open" }];
      const about = { owner: "learner", project, title: "Open sets", lead: "learner", usedAt: 0 } as const;
      return await db.insert("threads", { ...about, concept: await db.insert("concepts", { ...concept, project, parts }) });
    });
    app.thread = thread;
    await app.says("Hi", reply("other", asks(1, "Is it open?")));
    expect(await learner.state()).toEqual({ needs: 1 });
    await app.says("Yes.", reply("right"));
    await seconds(1);
    expect(await learner.state()).toMatchObject({ answers: 10 });
  });
});

describe("which answers it is fitted to", () => {
  /** How many of the answers given here the first fit is made to, once enough others have one answer each. */
  async function counted(gives: (learner: Awaited<ReturnType<typeof learnerWith>>) => Promise<void>) {
    const learner = await learnerWith([...names(10), "X", "Y"]);
    await gives(learner);
    for (const [i, name] of names(10).entries()) {
      await learner.answers(name, "right");
      const state = await learner.state();
      if ("answers" in state) return { answers: state.answers - (i + 1), concepts: 10 - (i + 1) };
    }
    throw new Error("Ten Concepts were not enough.");
  }

  test("those after a Concept was first mastered are left out, also once it was lost", async () => {
    const found = await counted(async ({ masters, answers }) => {
      await masters("X");
      await answers("X", "wrong");
      await answers("X", "right", "right");
    });
    expect(found).toEqual({ answers: 3, concepts: 1 });
  });

  test.each(["i_know_this", "i_dont_know_this"] as const)("a Concept with the correction %s is left out, also what is answered later", async (says) => {
    const found = await counted(async ({ app, map, answers }) => {
      await answers("X", "right");
      await app.learner.mutation(api.learnerModel.correct, { concept: map.idOf("X"), says });
      await answers("X", "right", "wrong");
    });
    expect(found).toEqual({ answers: 0, concepts: 0 });
  });

  test("those after a merge are left out, and those before stay with each of the two", async () => {
    const found = await counted(async ({ map, answers }) => {
      await answers("X", "right");
      await answers("Y", "wrong", "wants_answer");
      await map.merge("X", "Y", { 0: 0 });
      await answers("X", "right", "right");
    });
    expect(found).toEqual({ answers: 2, concepts: 2 });
  });

  test("a merge that was undone leaves nothing out", async () => {
    const found = await counted(async ({ map, answers }) => {
      await answers("X", "right");
      await answers("Y", "right");
      await map.merge("X", "Y");
      await answers("X", "right");
      await map.undo("X");
      await answers("Y", "right");
    });
    expect(found).toEqual({ answers: 4, concepts: 2 });
  });

  test("once the Learner corrects a merged Concept, all that is in it is left out", async () => {
    const found = await counted(async ({ map, answers }) => {
      await answers("X", "right");
      await answers("Y", "right");
      await map.merge("X", "Y");
      await map.knows("X");
    });
    expect(found).toEqual({ answers: 0, concepts: 0 });
  });

  test("those after a split are left out, on both halves", async () => {
    const found = await counted(async ({ map, answers }) => {
      await answers("X", "right", "right");
      await map.split("X", [1], "Half");
      await answers("X", "right");
      await answers("Half", "right");
    });
    expect(found).toEqual({ answers: 2, concepts: 1 });
  });

  test("a corrected Concept stays left out once the Parts that it had then are split off", async () => {
    const found = await counted(async ({ app, map, answers }) => {
      await answers("X", "right");
      await app.learner.mutation(api.learnerModel.correct, { concept: map.idOf("X"), says: "i_dont_know_this" });
      await app.learner.mutation(api.conceptEdits.addPart, { concept: map.idOf("X"), text: "three" });
      await map.split("X", [0, 1], "Half");
      await answers("X", "wrong");
    });
    expect(found).toEqual({ answers: 0, concepts: 0 });
  });

  test("those withdrawn or not counted are left out", async () => {
    const found = await counted(async ({ app, answers }) => {
      await answers("X", "partial", "wants_answer");
      await answers("Y", "wrong");
      await app.says("But that is right!", [judged("pushback", { misjudged: true }), "You are right."]);
    });
    expect(found).toEqual({ answers: 0, concepts: 0 });
  });

  test("those on a Concept that was deleted still say something about the Learner", async () => {
    const found = await counted(async ({ map, answers }) => {
      await answers("X", "right");
      await map.remove("X");
    });
    expect(found).toEqual({ answers: 1, concepts: 1 });
  });
});

describe("what it changes", () => {
  test("nothing by itself, and later answers go by the new values", async () => {
    const learner = await learnerWith([...names(10), "New"]);
    const { answers, all, app, map } = learner;
    for (const name of names(9)) await answers(name, "right");
    await learner.asked("C10");
    const before = await all();
    await app.says("So.", reply("right"));
    await seconds(1);
    expect(await learner.state()).toMatchObject({ answers: 10 });
    const after = await all();
    const others = (some: typeof before) => some.records.filter((_, i) => i !== 9);
    expect(others(after)).toEqual(others(before));
    // The answer that the fit came after went by the starting values too.
    expect(after.records[9]!.estimate).toBe(after.records[0]!.estimate);

    await answers("New", "right");
    expect((await map.record("New")).estimate).toBeCloseTo(NEW_PASS, 10);
    await answers("C1", "right");
    expect((await map.record("C1")).estimate).toBeCloseTo(SECOND_PASS, 10);
  });

  test("working everything out anew gives the same", async () => {
    const { answers, masters, all, map, startsAgain, state } = await learnerWithFit(["Mastered", "Merged", "Split"]);
    await masters("Mastered");
    await answers("Merged", "right");
    await map.merge("C1", "Merged");
    await answers("C1", "right", "wrong");
    await map.split("C2", [1], "Half");
    await answers("C3", ...Array<Kind>(21).fill("right"));
    const [before, fitBefore] = [await all(), await state()];
    expect(fitBefore).not.toMatchObject({ answers: 10 });

    await startsAgain();

    expect(await all()).toEqual(before);
    expect(await state()).toEqual(fitBefore);
  }, LONG);

  test("a model without values of its own begins at the starting values", async () => {
    const { app, map, asked } = await learnerWithFit(["New"]);
    await asked("New");
    await app.says("So.", reply("right", { model: "fake-2" }));
    expect((await map.record("New")).estimate).toBeCloseTo(NEW_JUDGE_PASS, 10);
  });

  test("answers from before this version are fitted to when the app starts, and keep the starting values", async () => {
    const learner = await learnerWith(names(10));
    const { app, answers, all, startsAgain, state } = learner;
    for (const name of names(9)) await answers(name, "right", "wrong");
    // As the version before left them.
    const forget = () =>
      app.t.run(async ({ db }) => {
        for (const { _id } of await db.query("concepts").collect()) await db.patch(_id, { outcomes: undefined });
      });
    await forget();
    await startsAgain();
    expect(await state()).toEqual({ needs: 1 });

    await answers("C10", "right");
    await app.t.run(async ({ db }) => {
      for (const { _id, entry } of await db.query("log").collect()) if (entry.type === "refit") await db.delete(_id);
    });
    await forget();
    const before = await all();
    await startsAgain();
    expect(await state()).toMatchObject({ answers: 19 });
    expect(await all()).toEqual(before);
  });

  test("deleting a Concept or its Project leaves the fit as it is", async () => {
    const { app, map, state, startsAgain } = await learnerWithFit();
    const before = await state();
    await map.remove("C1");
    expect(await state()).toEqual(before);
    await app.learner.mutation(api.projects.remove, { project: app.project });
    await app.t.finishAllScheduledFunctions(vi.runAllTimers);
    await startsAgain();
    expect(await state()).toEqual(before);
  });

  /** Fits by which two passes are enough. */
  const isSure = (app: Awaited<ReturnType<typeof learnerInThread>>) =>
    app.t.run(({ db }) =>
      db.insert("log", {
        owner: "learner", at: Date.now(),
        entry: { type: "refit", prior: 0.6, learn: 0.3, judges: [{ model: "fake-1", guess: 0.1, slip: 0.1 }], answers: 100, upTo: Date.now() },
      }),
    );

  test("the tutor goes on to the next Concept once this one is mastered by the values of now", async () => {
    const { app, map } = await learnerWith(["Next"], { lead: "tutor" });
    await isSure(app);
    await seconds(1);
    await app.says("Hi", reply("other", asks(1, "Is N normal?")));
    await app.says("Yes.", reply("right", asks(2, "Is a kernel normal?")));
    expect((await app.concept()).name).toBe("Normal subgroup");
    await app.says("Always.", reply("right", asks(1, "What is next?")));

    expect((await map.record("Taught")).status).toBe("mastered");
    expect((await app.concept()).name).toBe("Next");
  });

  test("whether an answer was a first Review goes by the values that the Concept was mastered with", async () => {
    const { app } = await learnerWith([]);
    await isSure(app);
    await seconds(1);
    await app.says("Hi", reply("other", asks(1, "Is N normal?")));
    await app.says("Yes.", reply("right", asks(2, "Is a kernel normal?")));
    await app.says("Always.", reply("right", asks(1, "Is A3 normal?")));
    vi.setSystemTime(new Date("2027-01-09T12:00Z"));
    await app.says("Yes.", reply("right"));
    expect((await app.learner.action(api.measures.get)).firstReviews).toMatchObject({ count: 1, of: 1 });
  });
});

describe("a Concept's details", () => {
  test("have the values that its answers went by, each time they changed", async () => {
    const { answers, map, app } = await learnerWithFit(["New"]);
    const STARTING = { prior: 0.2, learn: 0.1, guess: 0.2, slip: 0.1 };
    expect((await map.record("New")).values).toEqual([]);
    expect((await map.record("C1")).values).toEqual([STARTING]);

    await answers("C1", "right", "partial", "wrong");
    const { values, counted } = await map.record("C1");
    expect(counted).toBe(3);
    expect(values).toHaveLength(2);
    expect(values[0]).toEqual(STARTING);
    expect(values[1]!.prior).toBeGreaterThan(0.2);

    // By these alone, the estimate comes out as it is shown.
    let estimate = values[0]!.prior;
    for (const [i, passed] of [true, true, false].entries()) {
      const { learn, guess, slip } = values[i === 0 ? 0 : 1]!;
      const known = estimate * (passed ? 1 - slip : slip);
      const now = known / (known + (1 - estimate) * (passed ? guess : 1 - guess));
      estimate = now + (1 - now) * learn;
    }
    expect((await map.record("C1")).estimate).toBeCloseTo(estimate, 12);

    // After a correction, only later answers count.
    await app.learner.mutation(api.learnerModel.correct, { concept: map.idOf("C1"), says: "i_dont_know_this" });
    expect(await map.record("C1")).toMatchObject({ estimate: 0.2, counted: 0, values: [] });
    await answers("C1", "right");
    expect((await map.record("C1")).estimate).toBeCloseTo(NEW_PASS, 10);
  });
});

// The Learner's own, by which one pass on a new Concept gives 0.45 / 0.6 and then a fifth of the rest: 0.8.
const OWN = { prior: 0.5, learn: 0.2, guess: 0.3, slip: 0.1 };
const APPS = { prior: 0.2, learn: 0.1, guess: 0.2, slip: 0.1 };
// The estimates after one pass by the app's values and by the Learner's.
const [APPS_PASS, OWN_PASS] = [0.576470588235294, 0.8];
// What fit.py makes of the ten passes when it starts from the Learner's own: the estimate after a pass on a new
// Concept, and after one that another model judged.
const OWN_FIT_PASS = 0.8138588073799743;
const OWN_FIT_NEW_JUDGE_PASS = 0.8255921216287774;

describe("the Learner's own choice", () => {
  test("other starting values hold from the next result, and change nothing by themselves", async () => {
    const { answers, all, map, inUse, change } = await learnerWith(["Before", "After"]);
    expect(await inUse()).toEqual({ isOn: true, starting: APPS });
    await answers("Before", "right");
    const before = await all();

    await change({ starting: OWN });

    expect(await inUse()).toEqual({ isOn: true, starting: OWN });
    expect(await all()).toEqual(before);
    await answers("After", "right");
    expect((await map.record("After")).estimate).toBeCloseTo(OWN_PASS, 10);
    expect((await map.record("Before")).estimate).toBeCloseTo(APPS_PASS, 10);
  });

  test("an answer that was given before a change goes by the values from before it", async () => {
    const { app, asked, change, map } = await learnerWith(["Slow"]);
    await asked("Slow");
    app.willAnswer([20_000, judged("right"), "The reply."]);
    await app.send("So.");
    await seconds(1);
    await change({ starting: OWN });
    await seconds(30);
    expect((await map.record("Slow")).estimate).toBeCloseTo(APPS_PASS, 10);
  });

  test("they hold in every Project", async () => {
    const { app, change } = await learnerWith([]);
    await change({ starting: OWN });
    const project = await app.t.run(({ db }) => db.insert("projects", { owner: "learner", name: "Topology" }));
    const concept = await app.t.run(async ({ db }) => {
      const { _id, _creationTime, ...taught } = (await db.query("concepts").first())!;
      return await db.insert("concepts", { ...taught, project, parts: [{ id: "other", text: "what is open" }] });
    });
    app.thread = await app.learner.mutation(api.threads.workOn, { concept });
    await app.says("Hi", reply("other", asks(1, "Is it open?")));
    await app.says("Yes.", reply("right"));
    expect((await app.learner.query(api.learnerModel.get, { concept })).estimate).toBeCloseTo(OWN_PASS, 10);
  });

  test("the app's values can be had back", async () => {
    const { answers, map, inUse, change } = await learnerWith(["Own", "Back"]);
    await change({ starting: OWN });
    await answers("Own", "right");
    await change({ starting: APPS });
    expect(await inUse()).toEqual({ isOn: true, starting: APPS });
    await answers("Back", "right");
    expect((await map.record("Back")).estimate).toBeCloseTo(APPS_PASS, 10);
    expect((await map.record("Own")).estimate).toBeCloseTo(OWN_PASS, 10);
  });

  test("with fitting off, new results go by the starting values, and no number of answers brings a fit", async () => {
    const { answers, all, map, inUse, change } = await learnerWithFit(["Fitted", "Off"]);
    await answers("Fitted", "right");
    const before = await all();

    await change({ isOn: false });

    expect(await inUse()).toEqual({ isOn: false, starting: APPS });
    expect(await all()).toEqual(before);
    await answers("Off", "right");
    expect((await map.record("Off")).estimate).toBeCloseTo(APPS_PASS, 10);
    expect((await map.record("Fitted")).estimate).toBeCloseTo(NEW_PASS, 10);
    await change({ starting: OWN });
    await answers("C1", ...Array<Kind>(26).fill("right"));
    expect(await inUse()).toEqual({ isOn: false, starting: OWN });
  }, LONG);

  test("switching it on again fits at once to all answers, if ten Concepts have one", async () => {
    const { answers, state, inUse, change } = await learnerWith(names(10));
    await change({ isOn: false });
    for (const name of names(9)) await answers(name, "right");
    await change({ isOn: true });
    expect(await inUse()).toEqual({ isOn: true, starting: APPS });
    expect(await state()).toEqual({ needs: 1 });

    await change({ isOn: false });
    await answers("C10", "right");
    expect((await inUse()).fit).toBeUndefined();
    await change({ isOn: true });
    expect((await inUse()).fit).toMatchObject({ answers: 10, judges: [{ model: "fake-1" }] });
  });

  test("with fitting on, a fit is made at once from the Learner's own values, also for a model without its own", async () => {
    const { app, answers, asked, all, map, inUse, change } = await learnerWithFit(["New", "Judged"]);
    const before = await all();
    await change({ starting: OWN });
    expect(await inUse()).toMatchObject({ isOn: true, starting: OWN, fit: { answers: 10 } });
    expect(await all()).toEqual(before);

    await answers("New", "right");
    expect((await map.record("New")).estimate).toBeCloseTo(OWN_FIT_PASS, 10);
    await asked("Judged");
    await app.says("So.", reply("right", { model: "fake-2" }));
    expect((await map.record("Judged")).estimate).toBeCloseTo(OWN_FIT_NEW_JUDGE_PASS, 10);
  });

  test("a choice that is the same as before leaves the fit as it is", async () => {
    const { inUse, change } = await learnerWithFit();
    const before = await inUse();
    vi.setSystemTime(new Date("2027-01-02T12:00Z"));
    await change({ isOn: true, starting: APPS });
    expect(await inUse()).toEqual(before);
  });

  test("working everything out anew after several changes gives the same", async () => {
    const { answers, all, inUse, change, startsAgain } = await learnerWithFit(["Own", "Off", "On", "Back"]);
    await change({ starting: OWN });
    await answers("Own", "right", "wrong");
    await change({ isOn: false });
    await answers("Off", "right", "wrong");
    await answers("Own", "right");
    await change({ isOn: true });
    await answers("On", "right");
    await change({ starting: APPS });
    await answers("Back", "right");
    const before = [await all(), await inUse()];

    await startsAgain();

    expect([await all(), await inUse()]).toEqual(before);
  }, LONG);

  test("a fit that a stop of the app cut short is made when it starts", async () => {
    const { app, inUse, startsAgain } = await learnerWithFit();
    await app.t.run(({ db }) => db.insert("log", { owner: "learner", at: Date.now(), entry: { type: "choice", isOn: true, starting: OWN } }));
    expect((await inUse()).fit).toBeUndefined();
    await startsAgain();
    expect((await inUse()).fit).toMatchObject({ answers: 10 });
  });

  const LEAST = { prior: 0.01, learn: 0.01, guess: 0.01, slip: 0.01 };
  const MOST = { prior: 0.9, learn: 0.5, guess: 0.4, slip: 0.3 };

  test.each([LEAST, MOST])("values at the limits are taken: %o", async (starting) => {
    const { inUse, change } = await learnerWith([]);
    await change({ starting });
    expect((await inUse()).starting).toEqual(starting);
  });

  test.each([
    [{ prior: 0.009 }, "Known beforehand has to be from 1% to 90%."],
    [{ prior: 0.901 }, "Known beforehand has to be from 1% to 90%."],
    [{ learn: 0.009 }, "Learned from an answer has to be from 1% to 50%."],
    [{ learn: 0.501 }, "Learned from an answer has to be from 1% to 50%."],
    [{ guess: 0.009 }, "Lucky guess has to be from 1% to 40%."],
    [{ guess: 0.401 }, "Lucky guess has to be from 1% to 40%."],
    [{ slip: 0.009 }, "Slip has to be from 1% to 30%."],
    [{ slip: 0.301 }, "Slip has to be from 1% to 30%."],
    [{ slip: Number.NaN }, "Slip has to be from 1% to 30%."],
    [{ guess: 0, slip: 1 }, "Lucky guess has to be from 1% to 40%. Slip has to be from 1% to 30%."],
  ])("%o is refused with the reason, and nothing changes", async (wrong, reason) => {
    const { inUse, change } = await learnerWith([]);
    const refused = change({ isOn: false, starting: { ...OWN, ...wrong } });
    await expect(refused).rejects.toMatchObject({ data: { code: "OUT_OF_LIMITS", message: `This isn't saved. ${reason}` } });
    expect(await inUse()).toEqual({ isOn: true, starting: APPS });
  });
});

/** The year of prototype/data-model: 5,000 results on 130 Concepts. In it nearly all are soon mastered, unless their last Part is never asked about. */
test.each([[3, 400], [2, 4000]])("a fit over a year with %i of 3 Parts asked about stays within Convex's limits", async (partsAsked, atLeast) => {
  const { app, state, startsAgain } = await learnerWith([], { transactionLimits: true });
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const { _id, _creationTime, ...concept } = (await app.t.run(({ db }) => db.query("concepts").first()))!;
  const concepts = await app.t.run(({ db }) =>
    Promise.all(
      Array.from({ length: 130 }, (_, i) =>
        db.insert("concepts", { ...concept, name: `Concept ${i}`, parts: [0, 1, 2].map((k) => ({ id: `c${i}p${k}`, text: "Why it holds." })) }),
      ),
    ),
  );
  const results = Array.from({ length: 5000 }, (_, i) => {
    const c = Math.floor(random() * 130);
    const part = `c${c}p${Math.floor(random() * partsAsked)}`;
    const [kind, outcome] = random() < 0.7 ? (["right", "pass"] as const) : random() < 0.6 ? (["wrong", "miss"] as const) : (["partial", "not_counted"] as const);
    return { concept: concepts[c]!, at: Date.now() - (5000 - i) * 6_300_000, part, kind, outcome };
  }, LONG);
  for (let i = 0; i < 5000; i += 500) {
    await app.t.run(async ({ db }) => {
      for (const [n, { concept, at, ...result }] of results.slice(i, i + 500).entries()) {
        const said = { questionId: `q${i + n}`, question: "Why must every left coset be a right one? ".repeat(4), answer: "Because there are only two. ".repeat(10) };
        const entry = { type: "result" as const, ...result, ...said, answerFrom: [], model: "fake-1" };
        await db.insert("log", { owner: "learner", project: app.project, concept, at, entry });
      }
    });
  }

  await startsAgain();

  const { answers } = (await state()) as { answers: number };
  expect(answers).toBeGreaterThan(atLeast);
});
