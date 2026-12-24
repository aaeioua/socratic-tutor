import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

/** Answers once the functions are loaded. */
export const check = internalQuery({
  args: {},
  returns: v.literal("ok"),
  handler: async () => "ok" as const,
});
