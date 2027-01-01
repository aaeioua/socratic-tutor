/**
 * Whether the Learner's Claude plan has room for work in the background, asked before any is sent. Claude Code itself
 * only says that a request uses paid extra usage once Claude has taken it, and no option forbids that.
 */
import { isCovered, isRecord } from "../convex/checks.ts";
import type { ExtraAllowed, PlanUse, Problem } from "../convex/model.ts";

/** Why work in the background isn't sent, and whether it would have used paid extra usage. */
export type Held = { problem: Problem; isExtra?: true };

// So much is left to requests that are under way while the next one goes by what was last seen.
const NEARLY_FULL = 95;
const FULL = 100;
// The address that says it refuses whoever asks for every page of a book.
const LOOK_AGAIN_MS = 60_000;

const UNKNOWN: Problem = { message: "The app couldn't find out if this would use paid extra usage on your Claude plan, so nothing was sent. It tries again.", ofKey: true };

/** Remembers for a minute what the plan said. `look` asks Claude Code, without asking a model. */
export function planWatch(look: () => Promise<unknown>) {
  let last: { at: number; usage: Promise<unknown> } | undefined;
  async function read<Answer>(from: (usage: unknown) => Answer) {
    if (!last || Date.now() - last.at >= LOOK_AGAIN_MS) last = { at: Date.now(), usage: look() };
    const asked = last;
    try {
      return from(await asked.usage);
    } catch (error) {
      if (last === asked) last = undefined;
      throw error;
    }
  }
  return {
    /** Why work in the background must wait, if it must. */
    async holds(model: string, allowed: ExtraAllowed[]): Promise<Held | undefined> {
      try {
        return await read((usage) => heldBy(usage, model, allowed));
      } catch (error) {
        console.error("[claude] the plan's usage isn't known:", error);
        return { problem: UNKNOWN };
      }
    },
    /** How much of the two allowances that all models share is used. Fails if that isn't known. */
    use: () => read(useIn),
  };
}

function useIn(usage: unknown): PlanUse {
  const limits = isRecord(usage) && isRecord(usage.rate_limits) ? usage.rate_limits : {};
  const [fiveHours, week] = [limits.five_hour, limits.seven_day].map((one) =>
    isRecord(one) && typeof one.utilization === "number" ? { used: one.utilization, returnsAt: timeOf(one.resets_at) } : undefined,
  );
  if (!fiveHours && !week) throw new Error("It didn't say how much is used.");
  return { fiveHours, week };
}

/** Reads what Claude Code says of the plan. Its form may change, so anything unknown counts as no answer. */
function heldBy(usage: unknown, model: string, allowed: ExtraAllowed[]): Held | undefined {
  if (!isRecord(usage)) throw new Error("It said nothing.");
  // A key that is paid by use has no plan, and so no extra usage.
  if (usage.rate_limits_available === false) return undefined;
  const limits = usage.rate_limits;
  // A plan that can't have any doesn't name it.
  if (isRecord(limits) && isRecord(limits.five_hour) && !limits.extra_usage) return undefined;
  if (!isRecord(limits) || !isRecord(limits.extra_usage) || typeof limits.extra_usage.is_enabled !== "boolean") throw new Error("It didn't say if extra usage is on.");
  // Without it, Claude refuses what is too much, and that costs nothing.
  if (!limits.extra_usage.is_enabled) return undefined;

  const scoped = Array.isArray(limits.model_scoped) ? limits.model_scoped.filter(isRecord) : [];
  const ofModel = [
    ...(["opus", "sonnet"] as const).filter((family) => model.includes(family)).map((family) => limits[`seven_day_${family}`]),
    ...scoped.filter(({ display_name: name }) => typeof name === "string" && model.includes(name.toLowerCase())),
  ];
  const windows = [
    ...[limits.five_hour, limits.seven_day].map((one) => ({ one, onlyModel: undefined })),
    ...ofModel.map((one) => ({ one, onlyModel: true as const })),
  ].flatMap(({ one, onlyModel }) => (isRecord(one) && typeof one.utilization === "number" ? [{ used: one.utilization, until: timeOf(one.resets_at), onlyModel }] : []));
  if (windows.length === 0) throw new Error("It didn't say how much is used.");

  // Without a time, no yes can be told to be for it.
  const isAllowed = ({ until, onlyModel }: (typeof windows)[number]) => allowed.some((one) => one.onlyModel === onlyModel && until !== undefined && isCovered(until, one.until));
  // The one that returns last keeps it waiting longest.
  const byReturn = windows.filter((one) => !isAllowed(one)).toSorted((a, b) => (b.until ?? 0) - (a.until ?? 0));
  const full = byReturn.find(({ used }) => used >= FULL);
  const { until, onlyModel } = full ?? byReturn.find(({ used }) => used >= NEARLY_FULL) ?? {};
  if (full) return { problem: { message: "Your Claude allowance is used up, and your plan would go on with paid extra usage. Nothing is sent until you allow that at the top of the page.", until, onlyModel }, isExtra: true };
  if (!byReturn.some(({ used }) => used >= NEARLY_FULL)) return undefined;
  return { problem: { message: "Your Claude allowance is nearly used up, and your plan would go on with paid extra usage.", until, onlyModel } };
}

function timeOf(said: unknown) {
  const time = typeof said === "string" ? Date.parse(said) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
}
