import { ConvexError } from "convex/values";
import { isRecord } from "../../convex/checks";

/** The app's own words for a refusal, or the given ones for anything else. */
export function messageOf(error: unknown, otherwise: string) {
  const said: unknown = error instanceof ConvexError ? error.data : undefined;
  return isRecord(said) && typeof said.message === "string" ? said.message : otherwise;
}
