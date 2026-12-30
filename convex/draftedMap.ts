/**
 * What a job that drafts a Concept Map for a goal reads from the map, and what it puts there. The request to the
 * model is in draftMap.ts. It only ever adds to the map. A Concept from a Thread is put there in the same way.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { bridge, clearBridges } from "./bridges";
import { sure } from "./checks";
import { allConceptsOf, allLinksOf, betweenConcepts } from "./concepts";
import { attempt, endJob, forgetFirstReplies, pauseBook, putOff as putJobOff, requireDraft } from "./jobs";
import { linkCheck } from "./loops";
import { PRIOR } from "./mastery";
import { mergesIn } from "./merges";
import schema, { problem } from "./schema";

const { name, can } = schema.tables.concepts.validator.fields;
const parts = v.array(v.string());

export const mapGiven = v.array(v.object({ _id: v.id("concepts"), name, can, parts }));

/** The Concepts on the map as a request gives them, with the deleted and merged ones, so that those aren't made anew. */
export async function mapFor(ctx: QueryCtx, project: Id<"projects">) {
  return (await allConceptsOf(ctx, project)).map(({ _id, name, can, parts }) => ({ _id, name, can, parts: parts.map(({ text }) => text) }));
}

export const work = internalQuery({
  args: attempt,
  returns: v.object({ goal: v.string(), map: mapGiven }),
  handler: async (ctx, args) => {
    const { project, task } = await requireDraft(ctx, args);
    return { goal: task.goal, map: await mapFor(ctx, project) };
  },
});

// Why Chapters that the Learner didn't start should wait, if they should.
export const nearLimit = v.optional(problem);

export const putOff = internalMutation({
  args: { ...attempt.fields, problem, broken: v.boolean(), nearLimit },
  returns: v.null(),
  handler: async (ctx, { problem, broken, nearLimit, ...args }) => {
    await putJobOff(ctx, await requireDraft(ctx, args), { problem, broken }, nearLimit);
    return null;
  },
});

/** Ends the job because no map can be made of the goal, with what the model says about that. */
export const refuse = internalMutation({
  args: { ...attempt.fields, why: v.string(), nearLimit },
  returns: v.null(),
  handler: async (ctx, { why, nearLimit, ...args }) => {
    const job = await requireDraft(ctx, args);
    if (nearLimit) await pauseBook(ctx, job, nearLimit);
    await endJob(ctx, job, why);
    return null;
  },
});

const end = v.union(v.number(), v.id("concepts"));
export const draftedConcept = v.object({ name, can, parts });
export const draftedLink = v.object({ concept: end, prerequisite: end, reason: v.string() });

/** Puts Concepts on the map that a model drafted, with those of their links that close no loop. What is given for all is saved with each. */
export async function addDrafted(
  ctx: MutationCtx,
  { owner, project }: Pick<Doc<"jobs">, "owner" | "project">,
  concepts: Infer<typeof draftedConcept>[],
  links: Infer<typeof draftedLink>[],
  forAll: Partial<Pick<Doc<"concepts">, "quotes" | "taughtFrom" | "fromThread">> = {},
) {
  const ids: Id<"concepts">[] = [];
  for (const { name, can, parts } of concepts) {
    const made = await ctx.db.insert("concepts", {
      owner,
      project,
      name,
      can,
      parts: parts.map((text) => ({ id: crypto.randomUUID(), text })),
      quotes: [],
      drafted: true,
      status: "not_started",
      estimate: PRIOR,
      ...forAll,
    });
    ids.push(made);
  }

  // They are made again at the end, from what this adds to the links that they stand for.
  await clearBridges(ctx, project);
  const { conceptNow } = await mergesIn(ctx, project);
  const all = betweenConcepts(await allLinksOf(ctx, project));
  const mayJoin = linkCheck(
    all.filter(({ gone }) => !gone),
    all.filter(({ gone }) => gone === "removed"),
  );
  const idOf = (one: Infer<typeof end>) => (typeof one === "number" ? sure(ids[one]) : one);
  for (const { reason, ...link } of links) {
    const [concept, prerequisite] = [idOf(link.concept), idOf(link.prerequisite)];
    if (!mayJoin({ concept: conceptNow(concept), prerequisite: conceptNow(prerequisite) })) continue;
    await ctx.db.insert("links", { owner, project, concept, prerequisite: { concept: prerequisite }, reason, quote: "", addedBy: "app", drafted: true });
  }
  await bridge(ctx, project);
  await forgetFirstReplies(ctx, project);
  return ids;
}

/** Puts the new Concepts on the map with their links, all at once, and names the Project if it has only its goal for a name. */
export const finish = internalMutation({
  args: {
    ...attempt.fields,
    name: v.optional(v.string()),
    concepts: v.array(draftedConcept),
    matched: v.array(v.id("concepts")),
    links: v.array(draftedLink),
    nearLimit,
  },
  returns: v.null(),
  handler: async (ctx, { job: id, attempt, name, concepts, matched, links, nearLimit }) => {
    const job = await requireDraft(ctx, { job: id, attempt });
    const { project } = job;
    const ids = await addDrafted(ctx, job, concepts, links);

    const { namedByGoal } = sure(await ctx.db.get(project));
    if (namedByGoal && name) await ctx.db.patch(project, { name, namedByGoal: undefined });
    const { conceptNow } = await mergesIn(ctx, project);
    const known = await Promise.all([...new Set(matched.map(conceptNow))].map((one) => ctx.db.get(one)));
    const stayed = known.filter((one) => one && !one.deleted).length;
    await ctx.db.patch(job._id, { outcome: { added: ids.length, stayed, went: 0 } });
    if (nearLimit) await pauseBook(ctx, job, nearLimit);
    await endJob(ctx, job);
    return null;
  },
});
