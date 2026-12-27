/**
 * The links that stand in for deleted Concepts: what needed one of those now needs what it
 * needed. They are records of their own, so the Learner can remove one like any other link.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { sure } from "./checks";
import { allLinksOf, betweenConcepts, deletedIds, isShown } from "./concepts";
import { loopIn } from "./loops";
import type { Link } from "./loops";

type Needs = Pick<Doc<"links">, "concept" | "prerequisite">;
type Prerequisite = Needs["prerequisite"];

/**
 * Brings these links in line with the Concepts that are deleted now. None repeats another
 * link, closes a loop, or comes back after the Learner removed it.
 */
export async function bridge(ctx: MutationCtx, project: Id<"projects">) {
  const deleted = await deletedIds(ctx, project);
  const all = await allLinksOf(ctx, project);
  const own = all.filter((link) => !link.bridge);
  const taken = new Set(own.map(linkKey));
  const wanted = new Map(
    linksPast(own.filter(({ gone }) => !gone), all.filter(({ gone }) => gone === "removed"), deleted)
      .map((link) => [linkKey(link), link] as const)
      .filter(([key]) => !taken.has(key)),
  );

  const left = [];
  for (const link of all) {
    if (isKept(link) && !wanted.has(linkKey(link))) await ctx.db.delete(link._id);
    else left.push(link);
  }
  const there = new Set(left.filter((link) => link.bridge).map(linkKey));
  const missing = [...wanted].filter(([key]) => !there.has(key));
  if (missing.length === 0) return;

  const { owner } = sure(await ctx.db.get(project));
  const onMap: Link[] = betweenConcepts(left.filter((link) => !link.gone && isShown(link, deleted)));
  for (const [, { concept, prerequisite }] of missing) {
    if ("concept" in prerequisite) {
      const link = { concept, prerequisite: prerequisite.concept };
      if (loopIn(onMap, link)) continue;
      onMap.push(link);
    }
    await ctx.db.insert("links", { owner, project, concept, prerequisite, reason: "", quote: "", addedBy: "app", bridge: true });
  }
}

/** Takes them all away, but for the note of those that the Learner removed. */
export async function clearBridges(ctx: MutationCtx, project: Id<"projects">) {
  for (const link of await allLinksOf(ctx, project)) if (isKept(link)) await ctx.db.delete(link._id);
}

/** Whether this is one that the app keeps in line. One that the Learner removed stays as a note of that. */
export function isKept({ bridge, gone }: Pick<Doc<"links">, "bridge" | "gone">) {
  return bridge === true && gone !== "removed";
}

/** What each Concept on the map needs by way of deleted ones alone, but not of one that the Learner said it doesn't need. */
function linksPast(links: Needs[], removed: Needs[], deleted: Set<Id<"concepts">>): Needs[] {
  const notNeeded = new Set(removed.map(linkKey));
  const needs = Map.groupBy(links, ({ concept }) => concept);
  return [...needs].flatMap(([concept, own]) => {
    if (deleted.has(concept)) return [];
    // A set goes on to what is added to it on the way.
    const past = new Set(own.flatMap(({ prerequisite }) => (isOneOf(deleted, prerequisite) ? [prerequisite.concept] : [])));
    const found: Needs[] = [];
    for (const one of past) {
      for (const { prerequisite } of needs.get(one) ?? []) {
        if (isOneOf(deleted, prerequisite)) {
          if (!notNeeded.has(linkKey({ concept, prerequisite }))) past.add(prerequisite.concept);
        } else if (!("concept" in prerequisite) || prerequisite.concept !== concept) found.push({ concept, prerequisite });
      }
    }
    return found;
  });
}

function isOneOf(deleted: Set<Id<"concepts">>, prerequisite: Prerequisite): prerequisite is Extract<Prerequisite, { concept: unknown }> {
  return "concept" in prerequisite && deleted.has(prerequisite.concept);
}

/** Tells the links of a Project apart by what they lead from and to. */
export function linkKey({ concept, prerequisite }: Needs) {
  return `${concept} ${"concept" in prerequisite ? prerequisite.concept : `${prerequisite.chapter} ${ideaKey(prerequisite)}`}`;
}

/** Tells the ideas of one Chapter apart. */
export function ideaKey({ section, idea }: { section: string; idea: string }) {
  return JSON.stringify([section, idea]);
}
