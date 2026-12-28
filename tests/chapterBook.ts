// A book of three Chapters, a scripted model that finds their Concepts, and the Learner who has it. The test has to use fake timers.
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ModelRequest } from "../convex/model";
import schema from "../convex/schema";
import { fakeFetch } from "./fakeModel";
import type { Step } from "./fakeModel";
import { makePdf, numberedWords, prose } from "./pdf";

// Reading a PDF takes real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

// Three Chapters of four pages, in two sections each. The words of page 5 are p5w1, p5w2 and so on.
export const outline = [
  { level: 1, title: "Groups", page: 0 },
  { level: 2, title: "1.1 Definition of a group", page: 0 },
  { level: 2, title: "1.2 Subgroups", page: 2 },
  { level: 1, title: "Rings", page: 4 },
  { level: 2, title: "2.1 Definition of a ring", page: 4 },
  { level: 2, title: "2.2 Ideals", page: 6 },
  { level: 1, title: "Fields", page: 8 },
  { level: 2, title: "3.1 Definition of a field", page: 8 },
  { level: 2, title: "3.2 Extensions", page: 10 },
];
export const pageText = (n: number) => prose(numberedWords(60, `p${n}w`));
export const book = () => makePdf(Array.from({ length: 12 }, (_, i) => pageText(i + 1)), { outline });
// The parser takes the first line, up to the tenth word, for a running header.
export const wordsOn = (page: number, from = 11) => [0, 1, 2, 3, 4].map((i) => `p${page}w${from + i}`).join(" ");

/** The model's name for a section (s), a Concept on the map (m) or a waiting idea (p), which it finds in the request. */
function idOf(request: ModelRequest, kind: "s" | "m" | "p", words: string) {
  const lines = request.messages[0]!.text.split("\n").filter((line) => line.startsWith(kind));
  const line = lines.find((line) => /^.\d+: /.test(line) && line.includes(words));
  return line?.split(":")[0] ?? "not listed";
}
const isNew = (id: string) => /^c\d+$/.test(id);
/** A new Concept goes by its ID, and one on the map by its name. */
const conceptIn = (request: ModelRequest, one: string) => (isNew(one) ? one : idOf(request, "m", `: ${one}. `));

export type Reply = Step[] | ((request: ModelRequest) => Step[]);

const contents: Reply = [
  JSON.stringify({ entries: [0, 3, 6].map((n) => ({ n, kind: "chapter" })) }),
];

export type Concept = { id: string; section: string } & Record<string, unknown>;

export type Link = { from: string; to: string } & Record<string, unknown>;
type OnTheMap = {
  // The Concepts on the map that the Chapter teaches too, each by its name.
  matched?: ({ name: string; section: string } & Record<string, unknown>)[];
  // The Concept that each waiting idea belongs to.
  reliedOn?: Record<string, string | null>;
};

/** What the model finds in a Chapter. A Concept gives its section by its title. */
export function finds(
  concepts: Concept[],
  links: Link[] = [],
  earlier: ({ section: string } & Record<string, unknown>)[] = [],
  { matched = [], reliedOn = {} }: OnTheMap = {},
): Reply {
  return (request) => {
    const withId = <Item extends { section: string }>(item: Item) => ({
      ...item,
      section: idOf(request, "s", item.section),
    });
    return [
      JSON.stringify({
        matched: matched.map(({ name, ...match }) => ({ id: conceptIn(request, name), ...withId(match) })),
        concepts: concepts.map(withId),
        links: links.map((link) => ({
          ...link,
          from: conceptIn(request, link.from),
          to: conceptIn(request, link.to),
        })),
        earlier: earlier.map(withId),
        relied_on: Object.entries(reliedOn).map(([idea, concept]) => ({
          pid: idOf(request, "p", idea),
          concept: concept && conceptIn(request, concept),
        })),
      }),
    ];
  };
}

/** Two or more Parts for each Concept, by its place in the list. */
export function parts(...lists: string[][]): Reply {
  return [JSON.stringify({ concepts: lists.map((parts, i) => ({ id: `c${i + 1}`, parts })) })];
}

export const definition = {
  id: "c1",
  name: "Rings",
  shows: "Can say what a ring is.",
  section: "2.1 Definition of a ring",
  pages: [5, 6],
  quote: wordsOn(5),
};
export const ideal = {
  id: "c2",
  name: "Ideals",
  shows: "Can say what an ideal is.",
  section: "2.2 Ideals",
  pages: [7],
  quote: wordsOn(7),
};
export const twoParts = parts(["its operations", "its laws"], ["absorbing products", "being a subgroup"]);

export function learnerApp() {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  return {
    t,
    learner,
    /** Gives one reply to each request, in this order, and the last to all after it. */
    answerWith(...replies: Reply[]) {
      const left = [...replies];
      const scriptFor = (request: ModelRequest) => {
        const reply = left.length > 1 ? left.shift()! : left[0]!;
        return typeof reply === "function" ? reply(request) : reply;
      };
      vi.stubGlobal("fetch", vi.fn(fakeFetch(scriptFor)));
    },
    async until<Value>(what: () => Promise<Value>, isSo: (value: Value) => boolean) {
      for (let waited = 0; waited < 4000; waited++) {
        const value = await what();
        if (isSo(value)) return value;
        await vi.advanceTimersByTimeAsync(250);
        await new Promise((resolve) => void realTimeout(resolve, 1));
      }
      throw new Error(`It is still ${JSON.stringify(await what())}.`);
    },
    /** Adds the book, waits for its Chapters, and returns their IDs by title. */
    async withBook(pdf = book()) {
      this.answerWith(contents);
      const file = await t.run((ctx) => ctx.storage.store(new Blob([pdf])));
      const added = await learner.mutation(api.projects.create, { file, fileName: "Algebra.pdf" });
      const chapters = await this.settled(added.source);
      return { ...added, ...chapters };
    },
    /** Adds the same book to a Project once more, and returns the IDs of its Chapters. */
    async addBook(project: Id<"projects">) {
      this.answerWith(contents);
      const file = await t.run((ctx) => ctx.storage.store(new Blob([book()])));
      const source = await learner.mutation(api.sources.add, { project, file, fileName: "Another.pdf" });
      return { source, ...(await this.settled(source)) };
    },
    async settled(source: Id<"sources">) {
      const { chapters } = await this.until(
        () => learner.query(api.chapters.list, { source }),
        ({ state }) => state === "found",
      );
      const [first, second, third] = chapters.map(({ _id }) => _id);
      return { groups: first!, rings: second!, fields: third! };
    },
    start: (chapter: Id<"chapters">) => learner.mutation(api.chapters.start, { chapter }),
    progress: (thread: Id<"threads">) => learner.query(api.concepts.progress, { thread }),
    /** Goes on until finding a Chapter's Concepts has got this far. */
    async reaches(thread: Id<"threads">, state: string) {
      return (await this.until(() => this.progress(thread), (progress) => progress?.state === state))!;
    },
    /** A Project's Concepts with what no screen shows. */
    saved: (project: Id<"projects">) =>
      t.run((ctx) =>
        ctx.db
          .query("concepts")
          .withIndex("by_project", (q) => q.eq("project", project))
          .collect(),
      ),
    /** The pages that the tutor will be given for each Concept, by default from where it was first found. */
    async pagesGiven(project: Id<"projects">, from?: Id<"chapters">) {
      const concepts = await this.saved(project);
      return Object.fromEntries(
        concepts.map(({ name, quotes }) => [
          name,
          quotes.filter(({ chapter }) => chapter === (from ?? quotes[0]!.chapter)).flatMap(({ pages }) => pages),
        ]),
      );
    },
    /** Makes some of a Source's pages as long as in a big book, by their number. */
    lengthen: (source: Id<"sources">, lengths: Record<number, number>) =>
      t.run(async (ctx) => {
        for (const page of await ctx.db.query("pages").collect()) {
          const length = lengths[page.n];
          if (page.source !== source || !length) continue;
          await ctx.db.patch(page._id, { text: `${page.text}\n`.padEnd(length, "and so on ") });
        }
      }),
    concepts: (project: Id<"projects">) => learner.query(api.concepts.list, { project }),
    /** The names of the Concepts that each one needs, then the ideas from Chapters not yet started. */
    async needs(project: Id<"projects">) {
      const concepts = await this.concepts(project);
      const nameOf = (id: Id<"concepts">) => concepts.find(({ _id }) => _id === id)!.name;
      return Object.fromEntries(
        concepts.map(({ name, needs, needsAhead }) => [
          name,
          [...needs.map(nameOf), ...needsAhead.map(({ idea }) => `ahead: ${idea}`)],
        ]),
      );
    },
  };
}

export const concept = (id: string, name: string, page: number) => ({
  ...definition,
  id,
  name,
  pages: [page],
  quote: wordsOn(page),
});
export const partsFor = (count: number) => parts(...Array.from({ length: count }, () => ["one", "two"]));
export const must = (from: string, to: string) => ({
  from,
  to,
  why: `${to} is built on ${from}.`,
  quote: wordsOn(6),
  strength: "must",
});

export const group = {
  id: "c1",
  name: "Groups",
  shows: "Can say what a group is.",
  section: "1.1 Definition of a group",
  pages: [1],
  quote: wordsOn(1),
};
export const subgroup = {
  id: "c2",
  name: "Subgroups",
  shows: "Can say what a subgroup is.",
  section: "1.2 Subgroups",
  pages: [3],
  quote: wordsOn(3),
};
/** The second Chapter teaches a Concept again that is on the map from the first. */
export const again = (name: string, page: number) => ({
  name,
  section: "2.1 Definition of a ring",
  pages: [page],
  quote: wordsOn(page),
  adds: "",
});

/** What a model writes when a match is undone. */
export const version = (name: string): Step[] => [JSON.stringify({ name, shows: `Can explain ${name}.`, parts: ["what it is", "why it matters"] })];

/** What the Learner does to what a Concept needs. Concepts are found by their names. */
export async function editorOf(app: ReturnType<typeof learnerApp>, project: Id<"projects">, name: string) {
  const idOf = async (one: string) => (await app.concepts(project)).find((concept) => concept.name === one)!._id;
  const concept = await idOf(name);
  const { conceptEdits, learnerModel } = api;
  return {
    add: async (needed: string) =>
      app.learner.mutation(conceptEdits.addPrerequisite, { concept, prerequisite: await idOf(needed) }),
    remove: async (needed: string) =>
      app.learner.mutation(conceptEdits.removePrerequisite, { concept, prerequisite: { concept: await idOf(needed) } }),
    removeIdea: (idea: string) =>
      app.learner.mutation(conceptEdits.removePrerequisite, {
        concept,
        prerequisite: { idea, section: "2.1 Definition of a ring" },
      }),
    async undo() {
      const { lastEdit } = await app.learner.query(learnerModel.get, { concept });
      await app.learner.mutation(conceptEdits.undo, { concept, edit: lastEdit!._id });
    },
  };
}

/** Notes which pages each request shows, on its way to a reply. */
export function noting(shown: number[][], reply: Reply): Reply {
  return (request) => {
    const pages = [...request.messages[0]!.text.matchAll(/<page n="(\d+)">/g)];
    shown.push(pages.map(([, n]) => Number(n)));
    return typeof reply === "function" ? reply(request) : reply;
  };
}
