import type { Infer } from "convex/values";
import type { effortLevel } from "../../convex/schema";

/** What the Learner sees for each level of effort. */
export const LEVELS: Record<Infer<typeof effortLevel>, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};
