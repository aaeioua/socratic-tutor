import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// Loading it takes real time, which the fake timers don't wait for.
beforeAll(() => import("./addOffered"));
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const { offers, conceptEdits, chapters, threads } = api;
type App = Awaited<ReturnType<typeof learnerInThread>>;

const IDEA = "Simple groups";
/** A reply that answers, and says in its hidden line that this isn't on the map. */
const answers = (missing = IDEA, { chapter, says = "One without normal subgroups of its own." }: { chapter?: string; says?: string } = {}): Step[] => [
  judged("asks_fact", { missing, chapter }),
  says,
];
const written = { name: "Simple group", shows: "Can say what a simple group is.", parts: ["what it lacks", "why that matters"] };
/** What the model makes of the idea. The map's first Concept is m1. */
const concept = (over: object = {}): Step[] => [JSON.stringify({ matched: null, concept: written, links: [], ...over })];
const link = (from: string, to: string) => ({ from, to, why: "It is built on it.", strength: "must" });

const lastReply = async (app: App) => (await app.read()).at(-1)!;
const offerOf = async (app: App) => (await lastReply(app)).offer;
const names = async (app: App) => (await app.statuses()).map(([name]) => name);
const listed = async (app: App, name: string) =>
  (await app.learner.query(api.concepts.list, { project: app.project })).find((one) => one.name === name);

async function accept(app: App, ...replies: Step[][]) {
  app.willAnswer(...replies);
  await app.learner.mutation(offers.accept, { reply: (await lastReply(app))._id });
  for (let waited = 0; waited < 10 && (await offerOf(app))?.state === "adding"; waited++) await seconds(1);
}
const decline = async (app: App) => app.learner.mutation(offers.decline, { reply: (await lastReply(app))._id });
const undo = async (app: App) => app.learner.mutation(offers.undo, { reply: (await lastReply(app))._id });

async function learnerWithOffer(reply = answers()) {
  const app = await learnerInThread();
  await app.says("What is a simple group?", reply);
  return app;
}

test("the tutor answers, and the app offers to add what isn't on the map; nothing is added without a yes", async () => {
  const app = await learnerWithOffer();

  expect(await lastReply(app)).toMatchObject({ shown: "One without normal subgroups of its own.", offer: { state: "add", idea: IDEA } });
  await app.says("Thanks", [judged("other"), "Go on."]);

  expect(await offerOf(app)).toBeUndefined();
  expect(await names(app)).toEqual(["Normal subgroup"]);
});

test("the Concept is written by the Project's own model, if it has one", async () => {
  const app = await learnerWithOffer();
  await app.learner.action(api.modelSettings.chooseModel, { project: app.project, job: "concept_map", model: "claude-opus-5-6" });
  await accept(app, concept());
  expect(await offerOf(app)).toMatchObject({ state: "added" });
  expect(app.requests.at(-1)!.model).toBe("claude-opus-5-6");
});

test("after a yes, one request adds the Concept with its Parts and links", async () => {
  const app = await learnerWithOffer();

  await accept(app, concept({ links: [link("m1", "c1")] }));

  expect(await offerOf(app)).toMatchObject({ state: "added", concept: { name: "Simple group" } });
  const added = await listed(app, "Simple group");
  const [normal] = await app.learner.query(api.concepts.list, { project: app.project });
  expect(added).toMatchObject({ can: "Can say what a simple group is.", status: "not_started", needs: [normal!._id], fromThread: true });
  expect(added!.parts.map(({ text }) => text)).toEqual(["what it lacks", "why that matters"]);
  expect(added!.alsoIn).toEqual([]);
  // The reply, and the Concept.
  expect(app.requests).toHaveLength(2);
});

test("the Thread stays on what it was about, and an open question stays open", async () => {
  const app = await learnerWithQuestion();
  await app.says("What is a simple group?", answers());

  await accept(app, concept());

  expect((await app.concept()).name).toBe("Normal subgroup");
  expect(await app.isAsking()).toBe(true);
  await app.says("Yes, its cosets agree.", [judged("right"), "Right."]);
  expect(await app.statuses()).toEqual([["Normal subgroup", "learning"], ["Simple group", "not_started"]]);
});

test("nothing that the Learner said before counts for the new Concept, and Work on this begins it", async () => {
  const app = await learnerWithOffer();
  await accept(app, concept());
  const offer = await offerOf(app);

  await app.learner.mutation(threads.workOn, { concept: offer!.concept!._id, thread: app.thread });
  await app.says("Go", [judged("other"), "What does it lack?", asks(1, "What does it lack?")]);

  expect((await app.concept()).name).toBe("Simple group");
  expect((await app.details()).parts.flatMap(({ results }) => results)).toEqual([]);
  expect((await listed(app, "Simple group"))!.status).toBe("not_started");
});

test("the pages that the tutor cited become the Concept's pages", async () => {
  const app = await learnerInThread();
  await app.says("Hi", [judged("other"), "Hello."]);
  await app.says("What is a simple group?", answers(IDEA, { says: 'One of its own [p. 126 "A subgroup is normal if its cosets agree"].' }));

  await accept(app, concept());
  const { _id } = (await offerOf(app))!.concept!;
  await app.learner.mutation(threads.workOn, { concept: _id, thread: app.thread });
  await app.says("Go", [judged("other"), "Look at this."]);

  const chapter = (await listed(app, "Normal subgroup"))!.chapter;
  expect(await listed(app, "Simple group")).toMatchObject({ alsoIn: [chapter], fromThread: true });
  const sent = app.requests.at(-1)!.messages.at(-1)!.text;
  expect(sent).toContain('<page n="126">');
  expect(sent).not.toContain('<page n="127">');
});

test("after a No, it isn't offered again in that Thread, also once the message is edited, but it is in another", async () => {
  const app = await learnerWithOffer();

  await decline(app);

  expect(await offerOf(app)).toBeUndefined();
  await app.says("Tell me more about simple groups.", answers("simple groups"));
  expect(await offerOf(app)).toBeUndefined();
  expect(app.requests.at(-1)!.messages.at(-1)!.text).toContain(IDEA);

  const [message] = (await app.read()).toReversed().filter(({ role }) => role === "learner");
  app.willAnswer(answers());
  await app.learner.mutation(api.messages.edit, { message: message!._id, text: "And simple groups?" });
  await app.replyEnds();
  expect(await offerOf(app)).toBeUndefined();

  app.willAnswer(answers());
  app.thread = await app.learner.mutation(threads.start, { project: app.project, text: "What is a simple group?" });
  await app.replyEnds();
  expect(await offerOf(app)).toMatchObject({ idea: IDEA });
});

test("an offer that was ignored moves to the reply where it comes again", async () => {
  const app = await learnerWithOffer();

  await app.says("What about simple groups?", answers());

  expect((await app.read()).filter(({ offer }) => offer)).toHaveLength(1);
  expect(await offerOf(app)).toMatchObject({ state: "add", idea: IDEA });
});

test("an idea that is on the map by that name brings no offer", async () => {
  const app = await learnerWithOffer(answers("normal subgroup"));

  expect(await offerOf(app)).toBeUndefined();
});

test("if it is on the map under another name, the Learner is told which, and nothing is added", async () => {
  const app = await learnerWithOffer();

  await accept(app, concept({ matched: "m1", concept: null }));

  expect(await offerOf(app)).toMatchObject({ state: "on_map", concept: { name: "Normal subgroup" } });
  expect(await names(app)).toEqual(["Normal subgroup"]);
  // Nor is it offered again.
  await app.says("Simple groups?", answers());
  expect(await offerOf(app)).toBeUndefined();
});

test("one that the Learner deleted isn't added anew, and they can bring it back", async () => {
  const app = await learnerWithOffer();
  const { _id } = (await listed(app, "Normal subgroup"))!;
  await app.learner.mutation(conceptEdits.remove, { concept: _id });

  await accept(app, concept({ matched: "m1", concept: null }));

  expect(await offerOf(app)).toMatchObject({ state: "deleted", concept: { _id, name: "Normal subgroup" } });
  expect(await names(app)).toEqual([]);
  await app.learner.mutation(conceptEdits.bringBack, { concept: _id });
  expect(await offerOf(app)).toMatchObject({ state: "on_map" });
  expect(await names(app)).toEqual(["Normal subgroup"]);
});

test("its links never close a loop", async () => {
  const app = await learnerWithOffer();

  await accept(app, concept({ links: [link("m1", "c1"), link("c1", "m1")] }));

  const [normal, simple] = await app.learner.query(api.concepts.list, { project: app.project });
  expect(simple!.needs).toEqual([normal!._id]);
  expect(normal!.needs).toEqual([]);
});

/** A Learner with a Chapter that they haven't started. */
async function learnerBeforeChapter() {
  const app = await learnerInThread();
  const chapter = await app.t.run(async (ctx) => {
    const about = { title: "Simple Groups", kind: "chapter", firstPage: 200, lastPage: 220, first: "188", last: "208" } as const;
    return await ctx.db.insert("chapters", { owner: "learner", source: app.source, n: 5, ...about, conceptsFound: false });
  });
  return { app, chapter };
}

test("if a Chapter that isn't started covers it, the offer is to start that", async () => {
  const { app, chapter } = await learnerBeforeChapter();
  await app.says("What is a simple group?", answers(IDEA, { chapter: "Simple groups" }));

  expect(await offerOf(app)).toMatchObject({ state: "start", chapter: { _id: chapter, title: "Simple Groups" } });
  await expect(app.learner.mutation(offers.accept, { reply: (await lastReply(app))._id })).rejects.toMatchObject({ data: { code: "NO_OFFER" } });

  const thread = await app.learner.mutation(chapters.start, { chapter });
  await seconds(2);

  expect(await offerOf(app)).toMatchObject({ state: "started", chapter: { thread } });
  // Its Concepts are on their way.
  await app.says("And simple groups?", answers(IDEA, { chapter: "Simple Groups" }));
  expect(await offerOf(app)).toBeUndefined();
});

test("a Chapter is found by its title also without its number, but not if two have that title", async () => {
  const { app, chapter } = await learnerBeforeChapter();
  await app.t.run((ctx) => ctx.db.patch(chapter, { title: "5 Simple Groups" }));
  await app.says("What is a simple group?", answers(IDEA, { chapter: "Simple Groups (p. 188)" }));
  expect(await offerOf(app)).toMatchObject({ state: "start", chapter: { _id: chapter } });

  await app.t.run(async (ctx) => {
    const { _id: _, _creationTime: __, ...same } = (await ctx.db.get(chapter))!;
    await ctx.db.insert("chapters", { ...same, title: "9 Simple Groups" });
  });
  await app.says("And simple groups?", answers(IDEA, { chapter: "Simple Groups" }));
  expect(await offerOf(app)).toMatchObject({ state: "add" });
});

test("if the Chapter that covers it is started and lacks it, the offer is to add it", async () => {
  const app = await learnerWithOffer(answers(IDEA, { chapter: "Normal Subgroups" }));

  expect(await offerOf(app)).toMatchObject({ state: "add" });
});

test.each<[string, Step[], object]>([
  ["no model can answer", [{ message: "Your Claude allowance is used up.", until: 5 }], { message: "Your Claude allowance is used up.", until: 5 }],
  ["the answer makes no sense", ["I can't."], { message: "The model's answer made no sense." }],
  ["the Concept has no Parts", concept({ concept: { ...written, parts: [] } }), { message: "The model's answer made no sense." }],
  ["it doesn't say whether the map has it", concept({ matched: undefined }), { message: "The model's answer made no sense." }],
])("if %s, the offer stays with the reason, and can be taken up again", async (_, reply, problem) => {
  const app = await learnerWithOffer();

  await accept(app, reply);

  expect(await offerOf(app)).toMatchObject({ state: "add", problem });
  expect(await names(app)).toEqual(["Normal subgroup"]);
  await accept(app, concept());
  expect(await offerOf(app)).toMatchObject({ state: "added", concept: { name: "Simple group" } });
});

test("while the request is under way, the offer says so, and a second press asks nothing more", async () => {
  const app = await learnerWithOffer();
  app.willAnswer([1000, ...concept()]);
  const { _id: reply } = await lastReply(app);

  await app.learner.mutation(offers.accept, { reply });
  await app.learner.mutation(offers.accept, { reply });

  expect(await offerOf(app)).toMatchObject({ state: "adding" });
  await seconds(3);
  expect(await offerOf(app)).toMatchObject({ state: "added" });
  expect(app.requests).toHaveLength(2);
});

test("Undo takes the Concept off the map with its links, also if the Learner had chosen to work on it", async () => {
  const app = await learnerWithOffer();
  await accept(app, concept({ links: [link("c1", "m1")] }));
  const { _id } = (await offerOf(app))!.concept!;
  await app.learner.mutation(threads.workOn, { concept: _id, thread: app.thread });

  await undo(app);

  expect(await offerOf(app)).toBeUndefined();
  expect(await names(app)).toEqual(["Normal subgroup"]);
  expect((await listed(app, "Normal subgroup"))!.needs).toEqual([]);
  expect(await app.learner.query(api.concepts.deleted, { project: app.project })).toEqual([]);
  expect((await app.learner.query(threads.get, { thread: app.thread })).chosen).toBeUndefined();
});

test("once the Learner has edited the Concept, Undo is refused and it stays", async () => {
  const app = await learnerWithOffer();
  await accept(app, concept());
  const { _id } = (await offerOf(app))!.concept!;
  await app.learner.mutation(conceptEdits.rename, { concept: _id, name: "Simplicity" });

  await expect(undo(app)).rejects.toMatchObject({ data: { code: "IN_USE" } });

  expect(await names(app)).toContain("Simplicity");
});

test("once a Chapter teaches the Concept, Undo is refused, also if its page took the place of the cited one", async () => {
  const app = await learnerWithOffer(answers(IDEA, { says: 'This [p. 126 "A subgroup is normal if its cosets agree"].' }));
  await accept(app, concept());
  const { _id } = (await offerOf(app))!.concept!;
  // As when its Concepts are looked for again.
  await app.t.run(async (ctx) => {
    const { quotes } = (await ctx.db.get(_id))!;
    await ctx.db.patch(_id, { quotes: quotes.map((quote) => ({ ...quote, page: 139, words: "Kernels are normal", pages: [139] })) });
  });

  await expect(undo(app)).rejects.toMatchObject({ data: { code: "IN_USE" } });

  expect(await names(app)).toContain("Simple group");
});

test("if the message is edited while its Concept is being added, nothing is added, and it is offered again", async () => {
  const app = await learnerWithOffer();
  app.willAnswer([3000, ...concept()], answers());
  await app.learner.mutation(offers.accept, { reply: (await lastReply(app))._id });
  await seconds(1);
  const message = (await app.read()).at(-2)!;

  await app.learner.mutation(api.messages.edit, { message: message._id, text: "And what are simple groups?" });
  await app.replyEnds();
  await seconds(5);

  expect(await offerOf(app)).toMatchObject({ state: "add", idea: IDEA });
  expect(await names(app)).toEqual(["Normal subgroup"]);
});

test("while it is being added, it isn't offered a second time", async () => {
  const app = await learnerWithOffer();
  app.willAnswer([8000, ...concept()], answers());
  await app.learner.mutation(offers.accept, { reply: (await lastReply(app))._id });
  await seconds(1);

  await app.send("Simple groups?");
  await app.replyEnds();

  expect((await app.read()).flatMap(({ offer }) => (offer ? [offer.state] : []))).toEqual(["adding"]);
});

test("there is no offer in a Review", async () => {
  const app = await learnerInThread();
  await app.t.run(async (ctx) => {
    const { concept } = (await ctx.db.get(app.thread))!;
    const items = [{ concept: concept as Id<"concepts">, part: "part-a" }];
    await ctx.db.patch(app.thread, { lead: "tutor", review: { day: 0, begunAt: 0, items } });
  });

  await app.says("What is a simple group?", answers());

  expect(await offerOf(app)).toBeUndefined();
});

test("a Concept that was added stays when its Source is removed", async () => {
  const app = await learnerWithOffer(answers(IDEA, { says: 'This [p. 126 "A subgroup is normal if its cosets agree"].' }));
  await accept(app, concept());

  await app.learner.mutation(api.sources.remove, { source: app.source });

  expect(await names(app)).toEqual(["Simple group"]);
});

test("someone who isn't signed in can't answer an offer", async () => {
  const app = await learnerWithOffer();
  const reply = (await lastReply(app))._id;

  for (const one of [offers.accept, offers.decline, offers.undo]) {
    await expect(app.t.mutation(one, { reply })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  }
});
