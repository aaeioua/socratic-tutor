import { ConvexError } from "convex/values";

/** The app's own words for a refusal, or the given ones for anything else. */
export function messageOf(error: unknown, otherwise: string) {
  if (error instanceof ConvexError) return (error.data as { message: string }).message;
  return otherwise;
}
