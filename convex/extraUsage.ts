/**
 * Paid extra usage on the Learner's Claude plan, which goes on by itself once an allowance is used up if they have turned
 * it on with Anthropic. The app first hears of it from an answer that may have been charged. After that it asks the
 * Learner, and sends nothing more to Claude until they say yes or the allowance returns.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { isCovered } from "./checks";
import { resumeOn } from "./jobs";
import { hasClaude } from "./model";
import type { Problem } from "./model";
import { requireOwner } from "./owner";
import { problem, usedAllowance } from "./schema";
import { changeSettings, settingsOf } from "./settings";

export type UsedAllowance = Infer<typeof usedAllowance>;

// The shortest of Claude's allowances returns after this long. It is taken for one that comes without a time.
const SHORTEST_ALLOWANCE_MS = 5 * 60 * 60_000;

const model = usedAllowance.fields.model;

/** The allowances that are used up while the plan goes on with paid extra usage, and what the Learner said to that. */
export const get = query({
  args: {},
  returns: v.array(usedAllowance),
  handler: async (ctx) => (await usedUpNow(ctx, await requireOwner(ctx))).filter(({ extra }) => extra !== undefined),
});

/** Notes whether paid extra usage may be used until this allowance returns. It can be changed until then. */
export const answer = mutation({
  args: { model, isAllowed: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { model, isAllowed }) => {
    const owner = await requireOwner(ctx);
    const now = await usedUpNow(ctx, owner);
    const asked = now.find((one) => one.model === model);
    if (!asked?.extra) throw new ConvexError({ code: "NOT_ASKED", message: "Your allowance has returned, so there is nothing to answer any more." });
    const extra = isAllowed ? ("allowed" as const) : ("refused" as const);
    await changeSettings(ctx, owner, { usedAllowances: now.map((one) => (one === asked ? { ...one, extra } : one)) });
    // After a no they wait again, for the allowance. After a yes, what waited for that goes on too.
    await resumeOn(ctx, owner, undefined, ({ until }) => until !== undefined);
    return null;
  },
});

/** What holds before a request to one of Claude's models: why it isn't sent, or for which allowances it may use paid extra usage. */
export const before = internalQuery({
  args: { owner: v.string(), model: v.string() },
  returns: v.object({ problem: v.optional(problem), extraAllowed: v.array(v.object({ until: v.number(), onlyModel: v.optional(v.literal(true)) })) }),
  handler: async (ctx, { owner, model }) => {
    const its = allowancesOf(await usedUpNow(ctx, owner), model).filter(({ extra }) => extra !== undefined);
    const held = its.find(({ extra }) => extra === "refused") ?? its.find(({ extra }) => extra === "asks");
    return { problem: held && whyHeld(held), extraAllowed: its.filter(({ extra }) => extra === "allowed").map(({ until, model }) => ({ until, onlyModel: model === undefined ? undefined : (true as const) })) };
  },
});

export const note = internalMutation({
  args: { owner: v.string(), model, until: v.optional(v.number()), hasExtra: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { owner, model, until, hasExtra }) => {
    const now = await usedUpNow(ctx, owner);
    const said = now.find((one) => one.model === model && one.extra !== undefined);
    // What the Learner said holds until the time that they were told. A yes doesn't count for an allowance that returns later.
    if (said && !(said.extra === "allowed" && hasExtra && until && !isCovered(until, said.until))) return null;
    const time = Date.now();
    const noted = { model, until: until && until > time ? until : time + SHORTEST_ALLOWANCE_MS, extra: hasExtra ? ("asks" as const) : undefined };
    await changeSettings(ctx, owner, { usedAllowances: [...now.filter((one) => one.model !== model), noted] });
    return null;
  },
});

/** Those that haven't returned. None counts where there is no Claude to ask. */
export async function usedUpNow({ db }: QueryCtx, owner: string): Promise<UsedAllowance[]> {
  if (!hasClaude()) return [];
  const now = Date.now();
  return ((await settingsOf(db, owner))?.usedAllowances ?? []).filter(({ until }) => until > now);
}

/** Those that one of Claude's models goes by. */
export const allowancesOf = (usedUp: UsedAllowance[], model: string) => usedUp.filter((one) => one.model === undefined || one.model === model);

function whyHeld({ model, until, extra }: UsedAllowance): Problem {
  const onlyModel = model === undefined ? undefined : (true as const);
  if (extra === "refused") return { message: "Your Claude allowance is used up, and you didn't allow paid extra usage.", until, onlyModel };
  return { message: "Your Claude allowance is used up, and your plan goes on with paid extra usage. Nothing more is sent to Claude until you allow that at the top of the page.", until, onlyModel };
}
