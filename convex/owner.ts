import type { Auth } from "convex/server";
import { ConvexError } from "convex/values";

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
