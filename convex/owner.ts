import type { Auth } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { conceptNow, threadNow } from "./merges";

/** The owner ID of this install's Learner. See src/app/auth/token/route.ts. */
export const LEARNER = "learner";

/** Returns the caller's owner ID. Every public function calls this first. */
export async function requireOwner(ctx: { auth: Auth }): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({
      code: "NOT_SIGNED_IN",
      message: "You aren't signed in. Reload the page.",
    });
  }
  return identity.subject;
}

export async function requireProject(ctx: QueryCtx, owner: string, id: Id<"projects">) {
  const project = await ctx.db.get(id);
  if (project?.owner !== owner) {
    throw new ConvexError({ code: "NO_PROJECT", message: "This project doesn't exist." });
  }
}

/** Whether a record is in one of the owner's Projects. While a deleted one is cleared, some of its records are still there. */
export async function isInProject(ctx: QueryCtx, owner: string, record: { owner: string; project: Id<"projects"> } | null) {
  return record?.owner === owner && (await ctx.db.get(record.project)) !== null;
}

/** A Thread, with its Concepts as they are now that some were merged. */
export async function requireThread(ctx: QueryCtx, owner: string, id: Id<"threads">) {
  const thread = await ctx.db.get(id);
  if (!thread || !(await isInProject(ctx, owner, thread))) {
    throw new ConvexError({ code: "NO_THREAD", message: "This thread doesn't exist." });
  }
  return await threadNow(ctx, thread);
}

export async function requireChapter(ctx: QueryCtx, owner: string, id: Id<"chapters">) {
  const chapter = await ctx.db.get(id);
  if (!chapter || !(await isInProject(ctx, owner, await ctx.db.get(chapter.source)))) {
    throw new ConvexError({ code: "NO_CHAPTER", message: "This chapter doesn't exist." });
  }
  return chapter;
}

/** A Concept on the map. */
export async function requireConcept(ctx: QueryCtx, owner: string, id: Id<"concepts">) {
  const concept = await requireConceptOrDeleted(ctx, owner, id);
  if (concept.merged) {
    const { name } = await conceptNow(ctx, concept);
    throw new ConvexError({ code: "CONCEPT_MERGED", message: `This concept has been merged into “${name}”.` });
  }
  if (concept.deleted) {
    throw new ConvexError({ code: "CONCEPT_DELETED", message: "You have deleted this concept. Bring it back first." });
  }
  return concept;
}

export async function requireConceptOrDeleted(ctx: QueryCtx, owner: string, id: Id<"concepts">) {
  const concept = await ctx.db.get(id);
  if (!concept || !(await isInProject(ctx, owner, concept))) {
    throw new ConvexError({ code: "NO_CONCEPT", message: "This concept doesn't exist." });
  }
  return concept;
}

export async function requireSource(ctx: QueryCtx, owner: string, id: Id<"sources">) {
  const source = await ctx.db.get(id);
  if (!source || !(await isInProject(ctx, owner, source))) {
    throw new ConvexError({ code: "NO_SOURCE", message: "This source doesn't exist." });
  }
  return source;
}
