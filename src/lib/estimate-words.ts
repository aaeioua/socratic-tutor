import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { dollars } from "../../convex/spendingLimit";
import { counted } from "./counted";

/** What something will roughly take, before it is started. */
export type Estimate = Pick<FunctionReturnType<typeof api.estimates.start>, "costs" | "days">;
type Cost = Estimate["costs"][number];
type Cap = NonNullable<FunctionReturnType<typeof api.estimates.wholeBook>["chapters"]["cap"]>;

const CENT = 0.01;
/** Nothing that is charged costs nothing. */
const amount = (charge: number) => dollars(Math.max(CENT, charge));

/** All of it in a few words, such as "about $0.35", or nothing if there is no number that holds for all. */
export function inShort({ costs, days }: Estimate): string | undefined {
  if (costs.some((one) => one.kind === "paid" && one.charge === undefined)) return undefined;
  const sum = (kind: Cost["kind"]) =>
    costs.filter((one) => one.kind === kind).reduce((all, one) => all + ("requests" in one ? one.requests : 0) + ("charge" in one ? (one.charge ?? 0) : 0), 0);
  const [paid, free, ollama] = [sum("paid"), sum("free"), sum("ollama")];
  const all = [
    costs.some(({ kind }) => kind === "paid") && amount(paid),
    free > 0 && `${counted(free, "free request")}${days !== undefined && days > 1 ? ` over ${days} days` : ""}`,
    ollama > 0 && counted(ollama, "request"),
  ].filter(Boolean);
  return all.length > 0 ? `about ${all.join(" and ")}` : undefined;
}

/** What a button says, followed by what it will roughly take once that is known. */
export function withCost(label: string, estimate: Estimate | undefined) {
  const cost = estimate && inShort(estimate);
  return cost ? `${label}, ${cost}` : label;
}

/** What work of a single job takes, as a sentence. */
export function inFull({ costs, days }: Estimate): string | undefined {
  const [cost] = costs;
  switch (cost?.kind) {
    case undefined:
      return undefined;
    case "claude":
      return "This uses your Claude allowance, and may pause until that returns.";
    case "paid":
      return cost.charge === undefined ? "This uses your OpenRouter credit." : `This costs about ${amount(cost.charge)} on OpenRouter.`;
    case "ollama":
      return `This takes about ${counted(cost.requests, "request")} to your Ollama.`;
    case "free": {
      const requests = `This takes about ${counted(cost.requests, "free request")} on OpenRouter`;
      if (days === undefined) return `${requests}.`;
      return days === 1 ? `${requests}, which should be done within a day.` : `${requests}, and about ${days} days, because there are only so many a day.`;
    }
  }
}

const PERIODS = { daily: " today", weekly: " this week", monthly: " this month" };

/** What is left of the key's spending limit, and whether a job for a whole book will get through with that. */
export function ofCap({ limit, left, period }: Cap, willPause: boolean) {
  const has = `${dollars(Math.max(0, left))} of your key's ${dollars(limit)} limit is left${period ? PERIODS[period] : ""}.`;
  if (!willPause) return has;
  const goesOn = period ? "It goes on once the limit resets" : "It goes on once you raise the limit";
  return `${has} The job will pause before it finishes, because the last tenth is kept for tutoring. ${goesOn}.`;
}

/** What starting these Chapters asks of Claude, if it asks that for anything. One may have no pages to read that another has. */
export function startsOnClaude(chapters: Estimate[]) {
  const costs = chapters.flatMap((one) => one.costs);
  const [onClaude, others] = [costs.filter(({ kind }) => kind === "claude"), costs.filter(({ kind }) => kind !== "claude")];
  if (onClaude.length === 0) return undefined;
  const what = others.length === 0 ? "Starting a chapter" : onClaude.some(({ job }) => job === "reading") ? "Reading a chapter's pages" : "Finding a chapter's concepts";
  return `${what} uses your Claude allowance, and may pause until that returns.`;
}
