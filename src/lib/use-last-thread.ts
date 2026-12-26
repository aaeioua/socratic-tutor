import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

/**
 * The Thread that a Project opens on: undefined while loading, null if there is none.
 * A Review isn't one to come back to: the line above the Thread goes on with it.
 */
export function useLastThread(project: Id<"projects"> | undefined) {
  const threads = useQuery(api.threads.list, project ? { project } : "skip");
  return threads && (threads.find(({ isReview }) => !isReview)?._id ?? null);
}
