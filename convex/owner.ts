import type { Auth } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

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
    throw new ConvexError({ code: "NO_PROJECT", message: "This Project doesn't exist." });
  }
}

export async function requireThread(ctx: QueryCtx, owner: string, id: Id<"threads">) {
  const thread = await ctx.db.get(id);
  if (thread?.owner !== owner) {
    throw new ConvexError({ code: "NO_THREAD", message: "This Thread doesn't exist." });
  }
  return thread;
}

export async function requireChapter(ctx: QueryCtx, owner: string, id: Id<"chapters">) {
  const chapter = await ctx.db.get(id);
  if (chapter?.owner !== owner) {
    throw new ConvexError({ code: "NO_CHAPTER", message: "This Chapter doesn't exist." });
  }
  return chapter;
}

export async function requireConcept(ctx: QueryCtx, owner: string, id: Id<"concepts">) {
  const concept = await ctx.db.get(id);
  if (concept?.owner !== owner) {
    throw new ConvexError({ code: "NO_CONCEPT", message: "This Concept doesn't exist." });
  }
  return concept;
}

export async function requireSource(ctx: QueryCtx, owner: string, id: Id<"sources">) {
  const source = await ctx.db.get(id);
  if (source?.owner !== owner) {
    throw new ConvexError({ code: "NO_SOURCE", message: "This Source doesn't exist." });
  }
  return source;
}
