// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import type { FunctionReturnType } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { finds, judged, PLAN } from "../tests/fakeModel";
import { GOOD_KEY, KEY_WITHOUT_CAP } from "../tests/fakeOpenRouter";
import { seconds } from "../tests/learnerInThread";
import { onOllama } from "../tests/onOllama";
import { onOpenRouter, withBooks } from "../tests/onOpenRouter";
import { api } from "./_generated/api";

// Close to the end of a month in UTC. In New York it is still the day before.
const LATE_IN_JANUARY = Date.UTC(2027, 0, 31, 23, 30);

beforeEach(() => {
  vi.useFakeTimers({ now: LATE_IN_JANUARY - 24 * 60 * 60_000 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type Spending = FunctionReturnType<typeof api.spending.get>;
type Learner = Awaited<ReturnType<typeof onOpenRouter>>["learner"];

const near = (amount: number) => expect.closeTo(amount, 9) as number;
const spending = (app: { learner: Learner }) => app.learner.query(api.spending.get);
const jobsIn = ({ paid }: Spending) => Object.fromEntries(paid!.jobs.map(({ job, charge }) => [job, charge]));
/** What each Project was charged, by its name. */
const projectsIn = ({ paid }: Spending) => Object.fromEntries(paid!.projects.map(({ name, charge }) => [name ?? "no project", charge]));

/** Waits for the nth short test of a model. What it needs is loaded in real time. */
async function testEnds({ tested }: { tested: unknown[] }, n: number) {
  for (let waited = 0; waited < 100 && tested.length < n; waited++) {
    await vi.dynamicImportSettled();
    await seconds(0.2);
  }
  expect(tested).toHaveLength(n);
  await seconds(5);
}

/** A Learner who pays OpenRouter, once the short test of the model that they chose is done, which cost nothing. */
async function paying(options?: Parameters<typeof onOpenRouter>[0]) {
  const app = await onOpenRouter(options);
  app.state.charge = 0;
  await testEnds(app, 1);
  return app;
}

describe("what is charged", () => {
  test("for a reply, its lookup, its judging and a photo counts as tutoring, in its Project", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Cosets?", [finds({ search: ["cosets"] })], [judged("other"), "They are sets."]);
    expect(jobsIn(await spending(app))).toEqual({ tutoring: 0.5, concept_map: 0, reading: 0 });
    // The reply doesn't say how it judged the message, so that takes another request.
    await app.hears("Hi", ["Hello."], [judged("other")]);
    expect(jobsIn(await spending(app))).toMatchObject({ tutoring: 1 });
    app.answers.push(['<photo n="1">\n$x = 2$\n</photo>']);
    await app.learner.action(api.photos.read, { project: app.project, photos: [new Uint8Array([0xff, 0xd8, 0xff]).buffer] });
    const now = await spending(app);
    expect(now.month).toBe("2027-01");
    expect(now.paid!.charge).toBe(1.25);
    expect(projectsIn(now)).toEqual({ Algebra: 1.25, "no project": 0 });
  });

  test("for a reply that no one can use counts too, but not for a request that is refused", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Hi", ["Well, ", { finish: "length" }]);
    expect((await spending(app)).paid!.charge).toBe(0.25);
    await app.hears("Hi", { status: 402, error: { message: "Insufficient credits." } });
    await seconds(600);
    expect((await spending(app)).paid!.charge).toBe(0.25);
  });

  test("for a test of a model belongs to no Project", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.learner.mutation(api.modelTests.repeatShort, {});
    await testEnds(app, 2);
    expect(projectsIn(await spending(app))).toEqual({ "no project": 0.25 });
  });

  test("for the map and for pages is split by Project, and stays with the last name of a deleted one", async () => {
    const { app, first, second, requests, reading, state } = await withBooks();
    await seconds(10);
    state.charge = 0.01;
    await app.start(first.rings);
    await app.until(reading(first.source), ({ progress }) => progress === null && requests.length > 0);
    await app.until(() => app.concepts(first.project), (all) => all.length > 0);
    await seconds(10);
    const pages = requests.filter(({ messages }) => JSON.stringify(messages).includes("image_url")).length;
    expect(pages).toBeGreaterThan(0);
    const before = await spending(app);
    expect(jobsIn(before)).toMatchObject({ concept_map: near((requests.length - pages) * 0.01), reading: near(pages * 0.01) });
    const ofFirst = near(requests.length * 0.01);

    await app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: second.project });
    await app.learner.mutation(api.projects.rename, { project: first.project, name: "Rings at last" });
    await app.start(second.groups);
    await app.until(reading(second.source), ({ progress }) => progress === null);
    await app.until(() => app.concepts(second.project), (all) => all.length > 0);
    await seconds(10);
    await app.learner.mutation(api.projects.remove, { project: first.project });
    await seconds(60);
    const after = await spending(app);
    expect(after.paid!.projects.find(({ project }) => project === first.project)).toEqual({ project: first.project, name: "Rings at last", isDeleted: true, charge: ofFirst });
    const ofSecond = after.paid!.projects.find(({ project }) => project === second.project)!;
    expect(ofSecond).toMatchObject({ isDeleted: false });
    expect(ofSecond.charge).toBeGreaterThan(0);
    expect(after.paid!.charge).toEqual(near(requests.length * 0.01 + (projectsIn(after)["no project"] ?? 0)));
  });

  test("stays when its Thread is deleted", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Hi", [judged("other"), "Hello."]);
    await app.learner.mutation(api.threads.remove, { thread: app.thread });
    await seconds(60);
    expect(projectsIn(await spending(app))).toMatchObject({ Algebra: 0.25 });
  });

  test("belongs to the month in UTC in which it was asked for, and earlier months follow", async () => {
    vi.stubEnv("TZ", "America/New_York");
    const app = await paying();
    app.state.charge = 0.25;
    vi.setSystemTime(LATE_IN_JANUARY + 29 * 60_000);
    await app.hears("Hi", [judged("other"), "Hello."]);
    vi.setSystemTime(LATE_IN_JANUARY + 31 * 60_000);
    expect(await spending(app)).toMatchObject({ month: "2027-02", paid: { charge: 0, projects: [] }, earlier: [{ month: "2027-01", charge: 0.25 }] });
    app.state.charge = 0.5;
    await app.hears("Hi", [judged("other"), "Hello."]);
    vi.setSystemTime(Date.UTC(2027, 2, 1));
    const { month, earlier } = await spending(app);
    expect(month).toBe("2027-03");
    expect(earlier.map(({ month, charge }) => [month, charge])).toEqual([["2027-02", 0.5], ["2027-01", 0.25]]);
  });
});

describe("a request that ends before its charge comes", () => {
  test("because the Learner stopped it is looked up soon after", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    app.answers.push([judged("other"), "Hello", 20_000, "."]);
    await app.send("Hi");
    await seconds(2);
    await app.stop();
    await seconds(10);
    expect(projectsIn(await spending(app))).toMatchObject({ Algebra: 0.25 });
    await seconds(12 * 60 * 60);
    expect(projectsIn(await spending(app))).toMatchObject({ Algebra: 0.25 });
  });

  test("because the stream broke off counts as often as it was asked", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Hi", ["Hel", { breakOff: true }], [judged("other"), "Hello."]);
    await seconds(10);
    expect(projectsIn(await spending(app))).toMatchObject({ Algebra: 0.5 });
  });

  test("is asked about again if OpenRouter can't say yet, also once the app was restarted, and in the month that it was made", async () => {
    const app = await paying();
    vi.setSystemTime(LATE_IN_JANUARY);
    app.state.charge = 0.25;
    app.state.isBehind = true;
    app.answers.push([judged("other"), "Hello", 20_000, "."]);
    await app.send("Hi");
    await seconds(2);
    await app.stop();
    await seconds(20 * 60);
    expect((await spending(app)).paid!.charge).toBe(0);
    const { internal } = await import("./_generated/api");
    await app.t.action(internal.carryOn.halt, {});
    await app.t.mutation(internal.carryOn.start, {});
    app.state.isBehind = false;
    await seconds(60 * 60);
    expect(await spending(app)).toMatchObject({ month: "2027-02", paid: { charge: 0 }, earlier: [{ month: "2027-01", charge: 0.25 }] });
  });
});

describe("use of the key outside the app", () => {
  const look = async (app: Awaited<ReturnType<typeof paying>>) => {
    await app.learner.action(api.openRouterKey.refresh);
    return (await spending(app)).paid!.outside;
  };

  test("is what OpenRouter counted this month beyond what the app asked for", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Hi", [judged("other"), "Hello."]);
    app.state.usedThisMonth = 1;
    expect(await look(app)).toEqual(near(0.75));
    // What the app goes on to spend isn't taken from it.
    await app.hears("Hi", [judged("other"), "Hello."]);
    expect((await spending(app)).paid).toMatchObject({ charge: 0.5, outside: near(0.75) });
    // OpenRouter may be behind.
    app.state.usedThisMonth = 0.25;
    expect(await look(app)).toBe(0);
    vi.setSystemTime(Date.UTC(2027, 1, 2));
    expect((await spending(app)).paid!.outside).toBeUndefined();
  });

  test("is that of the key in use, and survives entering it again", async () => {
    const app = await paying();
    app.state.charge = 0.25;
    await app.hears("Hi", [judged("other"), "Hello."]);
    app.state.usedThisMonth = 1;
    await app.save(KEY_WITHOUT_CAP);
    expect((await spending(app)).paid!.outside).toBe(1);
    await app.save(GOOD_KEY);
    expect((await spending(app)).paid!.outside).toEqual(near(0.75));
  });
});

describe("where nothing is charged for a request", () => {
  test("free models show how many there were, and no dollars", async () => {
    const app = await paying();
    app.state.free = { left: 50, limit: 50 };
    await app.learner.action(api.modelSettings.chooseModel, { job: "tutoring", provider: "openrouter", model: "z-ai/glm-5.3:free" });
    await testEnds(app, 2);
    await app.hears("Hi", [judged("other"), "Hello."]);
    const now = await spending(app);
    // As many as OpenRouter counted: one to find out whether the model trains, its short test, and the reply.
    expect(app.state.free.left).toBe(47);
    expect(now.free).toBe(3);
    expect(now.paid!.charge).toBe(0);
    expect(now).not.toHaveProperty("ollama");
    expect(now).not.toHaveProperty("claude");
  });

  test("Ollama shows how many there were, and nothing of the others", async () => {
    const app = await onOllama();
    await seconds(20);
    const before = (await spending(app)).ollama ?? 0;
    await app.hears("Hi", [judged("other"), "Hello."]);
    const { month, ollama, ...others } = await spending(app);
    expect([month, ollama]).toEqual(["2027-01", before + 1]);
    expect(others).toEqual({ earlier: [] });
  });

  test("Claude shows the share of both allowances, and the last known with its time if it can't say", async () => {
    let known = true;
    const app = await onOpenRouter({ key: null, claude: { answer: () => [judged("other"), "Hello."], planUse: () => (known ? PLAN : undefined) } });
    expect(await spending(app)).toEqual({ month: "2027-01", earlier: [] });
    await app.hears("Hi");
    expect(await spending(app)).toEqual({ month: "2027-01", claude: {}, earlier: [] });
    await app.learner.action(api.spending.lookAtClaude);
    const seenAt = Date.now();
    await seconds(60);
    known = false;
    await expect(app.learner.action(api.spending.lookAtClaude)).rejects.toMatchObject({ data: { code: "NOT_KNOWN" } });
    expect((await spending(app)).claude).toEqual({ plan: { ...PLAN, seenAt: expect.closeTo(seenAt, -2) as number } });
  });
});

test("none of it is for a caller who isn't signed in", async () => {
  const app = await onOpenRouter();
  await expect(app.t.query(api.spending.get)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  await expect(app.t.action(api.spending.lookAtClaude)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
});
