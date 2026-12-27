/**
 * The rules that keep a Concept from needing itself by way of others. The Learner's links
 * win over the app's. Nothing here knows the database.
 */
import type { Id } from "./_generated/dataModel";
import { sure } from "./checks";

type Concept = Id<"concepts">;
/** A link between two Concepts on the map. */
export type Link = { concept: Concept; prerequisite: Concept };

/** The Concepts that a link would lead through in a circle, from the one that needs the other back to it. */
export function loopIn(links: Link[], { concept, prerequisite }: Link): Concept[] | undefined {
  const needs = Map.groupBy(links, (link) => link.concept);
  // Each Concept with the one that it was reached from. A map goes on to what is added to it on the way.
  const from = new Map<Concept, Concept>([[prerequisite, concept]]);
  for (const one of from.keys()) {
    if (one === concept) break;
    for (const next of needs.get(one) ?? []) if (!from.has(next.prerequisite)) from.set(next.prerequisite, one);
  }
  if (!from.has(concept)) return undefined;
  const loop = [concept];
  do loop.unshift(sure(from.get(sure(loop[0])))); while (loop[0] !== concept);
  return loop;
}

/**
 * Those of some links that have to go for the `fixed` ones to stand, which are the Learner's. Each
 * stays if it can, the first ones first. So if they are given oldest first, the one that goes from
 * a loop is the newest in it. One that repeats another or was removed goes too.
 */
export function unfit<One extends Link>(some: One[], fixed: Link[], removed: Link[] = []): One[] {
  const mayJoin = linkCheck(fixed, removed);
  return some.filter((link) => !mayJoin(link));
}

/**
 * Says of one link after another whether it may join those on the map: not if it
 * would close a loop with them, repeats one or was removed. One that may counts for the next.
 */
export function linkCheck(onMap: Link[], removed: Link[] = []) {
  const links = [...onMap];
  return (link: Link) => {
    if ([...links, ...removed].some((one) => isSame(one, link)) || loopIn(links, link)) return false;
    links.push({ concept: link.concept, prerequisite: link.prerequisite });
    return true;
  };
}

export function isSame(one: Link, other: Link) {
  return one.concept === other.concept && one.prerequisite === other.prerequisite;
}
