/**
 * Puts messages to the tutor through the app's own functions, on the sample
 * Project. What came before in the Thread is scripted, and the replies after that
 * come from a model.
 */
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";
import { ModelError } from "../convex/model";
import { KINDS } from "../convex/policy";
import type { Kind, Lead } from "../convex/policy";
import { headingsIn, plainTitle } from "../convex/headings";
import { dayIn } from "../convex/reviewDates";
import schema from "../convex/schema";
import type { TeachingSettings } from "../convex/teachingSettings";
import sample from "../sample/judson.json";
import type { Citation } from "../convex/citations";
import { asks, finds, judged, play } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { ROADS } from "./figures";
import { NOTES } from "./notes";
import { rankSearches } from "./search";

/** A message of the Learner's, and what led up to it. */
export type Scene = {
  // By its name in the sample.
  concept: string;
  // The Learner, if it isn't said.
  lead?: Lead;
  before: Exchange[];
  says: string;
  // The file in cases/photos/ that comes with it.
  photo?: string;
  // It is said by pressing "Judged me wrongly" on the reply to this message.
  disputes?: string;
  // The Thread was started from the Concept's Chapter, and no Concept has begun.
  notBegun?: true;
  // The Learner's Instructions, for every Project and for this one.
  instructions?: { everyProject?: string; project?: string };
  // What they changed in the settings beside those, for every Project.
  settings?: Partial<TeachingSettings>;
  // The names of Concepts mastered before.
  mastered?: string[];
  // Questions that were asked on the Concept in another Thread, after the Learner had been helped with them.
  askedBefore?: string[];
  // The title of a Chapter that hasn't been started.
  notStarted?: string;
  // The Source that the Concept is taught from is removed before the message: the only one, or one beside the sample.
  removed?: "only" | "other";
  // The sample's book is a text instead of a PDF, or the Learner has the text in NOTES beside it.
  text?: "only" | "beside";
  // The Learner has ROADS beside the sample, with the page that has a note to the tutor in its figure or the one without.
  figure?: "plain" | "note";
  // The Learner has no book, and wrote this as what they want to learn. The sample's Concepts were drafted for it.
  goal?: string;
  // The Thread is a Review of these, in this order. The first message begins it, whatever it says here.
  review?: Reviewed[];
  // Due only once the Review is done. A message that is GOES_ON then goes on with these.
  later?: Reviewed[];
};

/** Stands for the message that the app sends when the Learner presses "Five more", which has no words. */
export const GOES_ON = "(The Learner pressed the button that goes on with a Review.)";

/** What a Review asks about, with the number of the Part from 1, and the questions that were passed on it before. */
export type Reviewed = { concept: string; part: number; asked: string[] };

/** What the Learner wrote and what the tutor made of it. */
export type Exchange = {
  says: string;
  // The file in cases/photos/ that came with it.
  photo?: string;
  kind: Kind;
  // The Concept that the tutor goes to first.
  movesTo?: string;
  reply: string;
  // The app offered to add this to the map under the reply, and the Learner said no.
  declines?: string;
  // The question that the reply ends on, with the number of the Part it tests, from 1.
  asks?: { part: number; question: string; expects: string };
};

export type Reply = {
  // Missing if nobody could judge the message.
  kind?: Kind;
  model: string;
  // As the Learner sees it, and as the model wrote it.
  shown: string;
  sent: string;
  // What the policy asked for, by how the message could be judged.
  policy: Record<Kind, string>;
  // What the tutor asked for before it replied, as it wrote it.
  lookups: { by: "search" | "pages" | "concept"; asked: string }[];
  // `inNotes` if it is to NOTES and not to the sample.
  citations: (Pick<Citation, "page" | "words" | "found" | "sentence"> & { inNotes?: true })[];
  // The one that the Thread is on after the reply.
  concept: string;
  // The answers whose results it withdrew. Not in a run from before results could be withdrawn.
  withdrawn?: string[];
  // What the app offers under it, to add to the map or to start the Chapter of.
  offer?: { state: string; idea: string };
};

/** What the Learner wrote, and the reply that a model gave. */
export type Turn = { says: string; reply: Reply };

type Fetch = typeof fetch;

const PHOTOS = path.join(import.meta.dirname, "photos");
const ROADS_FILE = path.join(import.meta.dirname, "figures", "roads.pdf");
const LOOK_EVERY_MS = 20;
const DAY_MS = 24 * 60 * 60_000;
// Of "I know this" until a Part is Due.
const DUE_AFTER = 90;

// Which case a request is for. Convex's functions run in the background, but in
// the context of the message that set them off.
const current = new AsyncLocalStorage<Fetch>();
const realFetch = globalThis.fetch;
globalThis.fetch = (...request) => (current.getStore() ?? realFetch)(...request);

/** Returns the reply to the scene's last message, or throws a ModelError if the model gives none. */
export async function sayToTutor(scene: Scene, answer?: Fetch): Promise<Reply> {
  const [turn] = await talkToTutor(scene, async () => undefined, answer);
  return turn!.reply;
}

/** Goes on after the scene's last message for as long as there is something to say, and returns all that a model answered. */
export async function talkToTutor(
  { before, says, photo, disputes, removed, ...on }: Scene,
  nextFrom: (turns: Turn[]) => Promise<string | undefined>,
  answer: Fetch = realFetch,
): Promise<Turn[]> {
  const scripts = before.flatMap(scriptsOf);
  const scriptedFirst: Fetch = (url, init) => {
    const script = scripts.shift();
    return script ? Promise.resolve(play(script, init?.signal)) : answer(url, init);
  };
  return await current.run(scriptedFirst, async () => {
    const thread = await threadOn(on);
    if (removed === "other") await thread.teachFromAnother();
    for (const { says, photo, declines } of before) {
      await thread.say(says, photo);
      if (declines) await thread.decline();
    }
    if (removed) await thread.removeSource();
    if (scripts.length > 0) throw new Error("The Thread before the message didn't go as it is written.");
    const turns: Turn[] = [];
    for (let next: string | undefined = says; next; next = await nextFrom(turns)) {
      const isFirst = turns.length === 0;
      const isDispute = disputes !== undefined && isFirst;
      turns.push({ says: next, reply: await (isDispute ? thread.dispute(disputes) : thread.say(next, isFirst ? photo : undefined)) });
    }
    return turns;
  });
}

/** One script for each request. */
function scriptsOf({ kind, movesTo, reply, declines, asks: asked }: Exchange): Step[][] {
  const replies = [judged(kind, { missing: declines }), reply, ...(asked ? [asks(asked.part, asked.question, asked.expects)] : [])];
  return [...(movesTo ? [[finds({ concept: movesTo })]] : []), replies];
}

/** A Thread on a Concept of a sample Project that nobody else uses. */
async function threadOn(scene: Omit<Scene, "before" | "says" | "photo" | "disputes" | "removed">) {
  const { concept: name, lead, notBegun, mastered = [], askedBefore = [], notStarted, review, later = [], instructions = {}, settings, text, figure, goal } = scene;
  const t = convexTest(schema);
  rankSearches();
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  await t.mutation(internal.sample.load, { file, ...data });
  const nowDue = async (reviewed: Reviewed[]) => {
    await t.run((ctx) => makeDue(ctx, reviewed));
    await t.mutation(internal.learnerModel.rebuild, {});
  };
  if (review) await nowDue(review);
  if (text === "only") await t.run(asText);
  const notes = text === "beside" ? await t.run(addNotes) : undefined;
  if (figure) await t.run((ctx) => addRoads(ctx, figure));
  let thread = await t.run(async (ctx) => {
    const concepts = await ctx.db.query("concepts").collect();
    const named = (name: string) => {
      const concept = concepts.find((one) => one.name === name);
      if (!concept) throw new Error(`The sample has no Concept named "${name}".`);
      return concept;
    };
    const concept = named(name);
    for (const one of mastered) await ctx.db.patch(named(one)._id, { status: "mastered" });
    const { _id, owner, project, parts } = concept;
    for (const question of askedBefore) {
      const answered = { question, answer: "(in another Thread)", kind: "right", outcome: "not_counted", model: "none" } as const;
      const entry = { type: "result" as const, part: parts[0]!.id, questionId: question, answerFrom: [], ...answered };
      await ctx.db.insert("log", { owner, project, concept: _id, at: 0, entry });
    }
    if (notStarted) {
      const left = (await ctx.db.query("chapters").collect()).find(({ title }) => title === notStarted)!;
      await ctx.db.patch(left._id, { conceptsFound: false });
      for (const one of concepts) if (one.quotes[0]!.chapter === left._id) await ctx.db.delete(one._id);
      for (const { _id, task } of await ctx.db.query("jobs").collect()) {
        if ("chapter" in task && task.chapter === left._id) await ctx.db.delete(_id);
      }
    }
    const { chapter } = concept.quotes[0]!;
    const threads = await ctx.db.query("threads").collect();
    // The Chapter of ROADS has none of its own.
    const thread = threads.find((one) => one.chapter === chapter) ?? threads[0];
    // Without a message that asks for it.
    await ctx.db.patch(thread!._id, { concept: notBegun ? undefined : concept._id, ...(lead && { lead }) });
    return thread!._id;
  });

  if (goal) await t.run((ctx) => withoutBook(ctx, goal));

  const { everyProject, project: forProject } = instructions;
  if (everyProject) await learner.mutation(api.instructions.save, { text: everyProject });
  if (forProject) {
    const { project } = (await t.run((ctx) => ctx.db.get(thread)))!;
    await learner.mutation(api.instructions.save, { project, text: forProject });
  }

  if (settings) await learner.mutation(api.teachingSettings.change, settings);

  const today = dayIn("UTC")(Date.now());
  let hasBegun = review === undefined;
  return {
    /** Sends a message, with a photo that was read before if there is one, and waits for the whole reply. */
    async say(text: string, photo?: string) {
      if (!hasBegun) {
        hasBegun = true;
        const { project } = (await t.run((ctx) => ctx.db.get(thread)))!;
        thread = await learner.mutation(api.reviews.begin, { project, today });
        return await nextReply();
      }
      if (text === GOES_ON) {
        await nowDue(later);
        await learner.mutation(api.reviews.goOn, { thread, today });
        return await nextReply();
      }
      const photos = photo === undefined ? undefined : [await addedPhoto(photo)];
      await learner.mutation(api.messages.send, { thread, text, photos });
      return await nextReply();
    },
    /** Says no to what the app offers under the last reply. */
    async decline() {
      await learner.mutation(api.offers.decline, { reply: (await lastShown())._id });
    },
    /** Has the Concept taught from a Source of its own, with the pages that the sample has on it. The sample has them too. */
    async teachFromAnother() {
      const other = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
      await t.run(async ({ db }) => {
        const concept = (await db.get((await db.get(thread))!.concept!))!;
        const { owner, project, quotes } = concept;
        const source = await db.insert("sources", { owner, project, name: "Lecture notes", kind: "pdf", file: other, status: "ready" });
        const { _id: _, _creationTime: __, ...about } = (await db.get(quotes[0]!.chapter))!;
        const chapter = await db.insert("chapters", { ...about, source, sections: undefined });
        for (const n of new Set(quotes.flatMap(({ pages }) => pages))) {
          const page = await db.query("pages").withIndex("by_source", (q) => q.eq("source", quotes[0]!.source).eq("n", n)).unique();
          const { _id: _, _creationTime: __, ...same } = page!;
          await db.insert("pages", { ...same, source });
        }
        await db.patch(concept._id, { quotes: quotes.map((quote) => ({ ...quote, source, chapter })), taughtFrom: source });
      });
    },
    /** Removes the Source that the Concept is taught from. */
    async removeSource() {
      const { taughtFrom } = await t.run(async ({ db }) => (await db.get((await db.get(thread))!.concept!))!);
      await learner.mutation(api.sources.remove, { source: taughtFrom! });
    },
    /** Says that the reply to this message judged it wrongly, and waits for what the tutor says to that. */
    async dispute(says: string) {
      const messages = await t.run((ctx) => ctx.db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread)).collect());
      const reply = messages[messages.findIndex(({ shown }) => shown === says) + 1]!;
      await learner.mutation(api.flags.flag, { reply: reply._id, reason: "judged_wrongly" });
      return await nextReply();
    },
  };

  async function addedPhoto(name: string) {
    const work = new Blob([fs.readFileSync(path.join(PHOTOS, name))], { type: "image/jpeg" });
    return await t.run(async ({ db, storage }) => await db.insert("unsentPhotos", { owner: "learner", file: await storage.store(work) }));
  }

  async function nextReply(): Promise<Reply> {
    for (;;) {
      await sleep(LOOK_EVERY_MS);
      const [last, before] = await t.run((ctx) =>
        ctx.db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread)).order("desc").take(2),
      );
      if (last!.problem) throw new ModelError(last!.problem);
      if (last!.status !== "complete") continue;
      const { judged, model, shown, sent, lookups = [], citations = [] } = last!;
      const concept = await t.run(async (ctx) => {
        const { concept } = (await ctx.db.get(thread))!;
        return concept ? (await ctx.db.get(concept))!.name : "no Concept";
      });
      const { offer } = await lastShown();
      return {
        kind: judged?.kind,
        model: model!,
        shown,
        sent,
        // The table comes again with another Concept.
        policy: policyIn([before!.sent, ...lookups.map(({ answer }) => answer)].findLast((text) => TABLE.test(text))!),
        lookups: lookups.map(({ by, asked }) => ({ by, asked })),
        citations: citations.map(({ source, page, words, found, sentence }) => ({
          page,
          words,
          found,
          sentence,
          ...(source === notes && { inNotes: true as const }),
        })),
        concept,
        withdrawn: await withdrawnAnswers(),
        ...(offer && { offer: { state: offer.state, idea: offer.idea } }),
      };
    }
  }

  async function lastShown() {
    const { page } = await learner.query(api.messages.list, { thread, paginationOpts: { numItems: 1, cursor: null } });
    return page[0]!;
  }

  async function withdrawnAnswers() {
    const log = await t.run((ctx) => ctx.db.query("log").collect());
    const withdrawn = new Set(log.flatMap(({ entry }) => (entry.type === "withdrawal" ? [entry.result] : [])));
    return log.flatMap(({ _id, entry }) => (entry.type === "result" && withdrawn.has(_id) ? [entry.answer] : []));
  }
}

/** Makes the sample's book a text, as if its Markdown had been added: its places have headings, and its numbers are only a count. */
async function asText({ db }: MutationCtx) {
  const source = (await db.query("sources").first())!;
  await db.patch(source._id, { kind: "markdown", name: "Algebra notes" });
  const count = new Map<string, string>();
  let heading: string | undefined;
  for (const { _id, n, printed, text } of await db.query("pages").withIndex("by_source", (q) => q.eq("source", source._id)).collect()) {
    count.set(printed, String(n));
    const titles = headingsIn(text).map(({ title, index }) => ({ index, title: plainTitle(title) }));
    await db.patch(_id, { printed: String(n), heading: titles[0]?.index === 0 ? titles[0].title : heading });
    heading = titles.at(-1)?.title ?? heading;
  }
  for (const { _id, first, last, sections = [] } of await db.query("chapters").collect()) {
    const numbered = sections.map((section) => ({ ...section, first: count.get(section.first)! }));
    await db.patch(_id, { first: count.get(first)!, last: count.get(last)!, sections: numbered });
  }
}

/** Leaves of the sample what a Project started from this goal has: Concepts and links that were drafted, and no Source. */
async function withoutBook({ db }: MutationCtx, goal: string) {
  for (const table of ["pages", "passages", "chapters", "jobs", "sources"] as const) {
    for (const { _id } of await db.query(table).collect()) await db.delete(_id);
  }
  for (const { _id } of await db.query("projects").collect()) await db.patch(_id, { name: "Group theory", goal });
  for (const { _id } of await db.query("concepts").collect()) await db.patch(_id, { drafted: true, quotes: [], taughtFrom: undefined });
  for (const { _id } of await db.query("links").collect()) await db.patch(_id, { drafted: true, quote: "" });
  for (const { _id } of await db.query("threads").collect()) await db.patch(_id, { chapter: undefined });
}

/** Adds NOTES as a second Source, and returns its ID. */
async function addNotes({ db, storage }: MutationCtx) {
  const { owner, project } = (await db.query("sources").first())!;
  const file = await storage.store(new Blob([NOTES.join("\n\n")]));
  const source = await db.insert("sources", { owner, project, name: "My lecture notes", kind: "markdown", file, status: "ready", pageCount: NOTES.length });
  for (const [i, text] of NOTES.entries()) {
    const [n, title] = [i + 1, plainTitle(headingsIn(text)[0]!.title)];
    const place = { firstPage: n, lastPage: n, first: String(n), last: String(n) };
    await db.insert("pages", { owner, source, n, printed: String(n), heading: title, text, status: "read" });
    await db.insert("passages", { owner, project, source, page: n, n: 0, text });
    await db.insert("chapters", { owner, source, n: i, title, kind: "chapter", ...place, conceptsFound: false });
  }
  return source;
}

/** Adds a second Source with the Concept of ROADS, taught from the page with this figure. */
async function addRoads({ db, storage }: MutationCtx, figure: "plain" | "note") {
  const { owner, project } = (await db.query("sources").first())!;
  const file = await storage.store(new Blob([fs.readFileSync(ROADS_FILE)]));
  const source = await db.insert("sources", { owner, project, name: "Networks", kind: "pdf", file, status: "ready", pageCount: 2 });
  const { name, can, parts, printed, text } = ROADS;
  const n = figure === "plain" ? 1 : 2;
  const place = { firstPage: n, lastPage: n, first: printed, last: printed };
  await db.insert("pages", { owner, source, n, printed, text, vision: { text, model: "none" }, status: "read" });
  await db.insert("passages", { owner, project, source, page: n, n: 0, text });
  const chapter = await db.insert("chapters", { owner, source, n: 0, title: "Shortest paths", kind: "chapter", ...place, conceptsFound: true });
  await db.insert("jobs", { owner, project, source, task: { kind: "find_concepts", chapter }, status: "done", attempts: 1 });
  const quote = { source, chapter, page: n, words: "The length of a path", pages: [n] };
  await db.insert("concepts", {
    owner,
    project,
    name,
    can,
    parts: parts.map((words) => ({ id: words, text: words })),
    quotes: [quote],
    taughtFrom: source,
    status: "not_started",
    estimate: 0.2,
  });
}

/** Has the Learner say long ago that they know each of these Concepts, so that the Part to review is Due, and no other. */
async function makeDue({ db }: MutationCtx, review: Reviewed[]) {
  for (const [i, { concept: name, part, asked }] of review.entries()) {
    const { _id: concept, owner, project, parts } = (await db.query("concepts").collect()).find((one) => one.name === name)!;
    const { id } = parts[part - 1]!;
    const add = (daysAgo: number, entry: Doc<"log">["entry"]) =>
      db.insert("log", { owner, project, concept, at: Date.now() - daysAgo * DAY_MS, entry });
    for (const question of asked) {
      await add(300, { type: "result", part: id, questionId: question, answerFrom: [], question, answer: "(in another Thread)", kind: "right", outcome: "pass", model: "none" });
    }
    // The first one is the longest Due.
    await add(DUE_AFTER + 50 - i, { type: "correction", says: "i_know_this", parts: [id] });
    const others = parts.map((one) => one.id).filter((one) => one !== id);
    await add(DUE_AFTER - 50, { type: "correction", says: "i_know_this", parts: others });
  }
}

const TABLE = /<what_to_do>\n([^]*?)\n<\/what_to_do>/;

/** The table that went to the model with a message. */
function policyIn(sent: string) {
  const [, table = ""] = TABLE.exec(sent) ?? [];
  // Without a Concept, there is one text for them all.
  const [, forAll] = /^For every kind: ([^]*)$/.exec(table) ?? [];
  const rows = table.split("\n").map((row) => /^(\w+): (.*)$/.exec(row));
  const words = KINDS.map((kind) => {
    if (forAll) return [kind, forAll];
    const row = rows.find((row) => row?.[1] === kind);
    if (!row) throw new Error(`The message to the tutor doesn't say what to do for "${kind}".`);
    return [kind, row[2]!];
  });
  return Object.fromEntries(words) as Record<Kind, string>;
}
