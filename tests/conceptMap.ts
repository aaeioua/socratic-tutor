// A Project with several Concepts, and what the Learner does with them.
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { seconds } from "./learnerInThread";
import type { learnerInThread } from "./learnerInThread";

type App = Awaited<ReturnType<typeof learnerInThread>>;

/** A Project with these Concepts besides the one being taught, and what the Learner does with them. */
export async function withConcepts(app: App, ...names: string[]) {
  const { learner, project, t } = app;
  const ids: Record<string, Id<"concepts">> = { Taught: (await app.concept())._id };
  for (const [i, name] of names.entries()) {
    const n = 200 + i;
    ids[name] = await app.addConcept(name, [{ n, printed: `${n}`, text: `All about ${name}.` }]);
  }
  const idOf = (name: string) => ids[name]!;
  const nameOf = (id: Id<"concepts">) => Object.keys(ids).find((name) => ids[name] === id)!;
  const does = async (edit: Promise<unknown>) => {
    await edit;
    await seconds(1);
  };
  const list = () => learner.query(api.concepts.list, { project });
  const record = (name: string) => learner.query(api.learnerModel.get, { concept: idOf(name) });
  const partsOf = async (name: string) => (await list()).find(({ _id }) => _id === idOf(name))!.parts;
  const splitting = async (name: string, places: number[]) => {
    const parts = await partsOf(name);
    return { concept: idOf(name), moved: places.map((place) => parts[place]!.id) };
  };
  const merging = async (name: string, other: string, pairs: Record<number, number>) => {
    const [own, others] = [await partsOf(name), await partsOf(other)];
    return {
      concept: idOf(name),
      other: idOf(other),
      pairs: Object.entries(pairs).map(([part, same]) => ({ part: others[Number(part)]!.id, same: own[same]!.id })),
    };
  };
  return {
    idOf,
    list,
    record,
    names: async () => (await list()).map(({ _id }) => nameOf(_id)),
    deleted: async () => (await learner.query(api.concepts.deleted, { project })).map(({ _id }) => nameOf(_id)),
    /** Every link on the map, in alphabetical order. "A B" says that A needs B, or the idea B. */
    links: async () =>
      (await list())
        .flatMap(({ _id, needs, needsAhead }) => [...needs.map(nameOf), ...needsAhead.map(({ idea }) => idea)].map((one) => `${nameOf(_id)} ${one}`))
        .toSorted(),
    /** The app's own links, oldest first. */
    async linked(...links: string[]) {
      for (const link of links) {
        const [concept, prerequisite] = link.split(" ").map(idOf);
        await t.run((ctx) =>
          ctx.db.insert("links", {
            owner: "learner", project, concept: concept!, prerequisite: { concept: prerequisite! },
            reason: "Built on it.", quote: "words", addedBy: "app",
          }),
        );
        await seconds(1);
      }
    },
    add: (name: string, needed: string) =>
      does(learner.mutation(api.conceptEdits.addPrerequisite, { concept: idOf(name), prerequisite: idOf(needed) })),
    unlink: (name: string, needed: string) =>
      does(learner.mutation(api.conceptEdits.removePrerequisite, { concept: idOf(name), prerequisite: { concept: idOf(needed) } })),
    undo: async (name: string) =>
      does(learner.mutation(api.conceptEdits.undo, { concept: idOf(name), edit: (await record(name)).lastEdit!._id })),
    knows: (name: string) => does(learner.mutation(api.learnerModel.correct, { concept: idOf(name), says: "i_know_this" })),
    remove: (name: string) => does(learner.mutation(api.conceptEdits.remove, { concept: idOf(name) })),
    bringBack: (name: string) => does(learner.mutation(api.conceptEdits.bringBack, { concept: idOf(name) })),
    /** Merges the second into the first, with its Parts paired by their places: { 1: 0 } has its second be the first's first. */
    async merge(name: string, other: string, pairs: Record<number, number> = {}) {
      await does(learner.mutation(api.conceptEdits.merge, await merging(name, other, pairs)));
    },
    /** Splits these Parts of a Concept off, by their places. What is new can be spoken of by its name from then on. */
    async split(name: string, places: number[], other: string) {
      ids[other] = await learner.mutation(api.conceptEdits.split, { ...(await splitting(name, places)), name: other });
      await seconds(1);
    },
    splitPreview: async (name: string, places: number[]) => learner.query(api.splitStep.preview, await splitting(name, places)),
    preview: async (name: string, other: string, pairs: Record<number, number> = {}) =>
      learner.query(api.mergeStep.preview, await merging(name, other, pairs)),
    dropped: async (name: string) =>
      (await record(name)).dropped.map(({ concept, prerequisite, addedBy }) => `${nameOf(concept)} ${nameOf(prerequisite)}, ${addedBy}'s`),
  };
}
