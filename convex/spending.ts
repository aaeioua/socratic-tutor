/**
 * What the Learner's requests to models cost, and how many there were. Each has a record of its own, which stays when
 * what it was for is deleted. What they come to is added up as they are made, because a page can't read them all.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { isFree } from "./freeModels";
import { hasClaude, planUse } from "./model";
import type { PlanUse } from "./model";
import { chargeOf, COUNTED_AFTER_MS, lookAtKey } from "./openRouter";
import { requireOwner } from "./owner";
import schema, { claudePlan, settingJob, spentOn } from "./schema";
import { changeSettings, settingsOf } from "./settings";

type Cost = Doc<"costs">;
type Sum = Doc<"spending">;

// By then a reply has ended, whatever became of the action that asked for it.
const LOST_AFTER_MS = 6 * 60_000;
// How long it waits before each other look for a charge that OpenRouter doesn't know yet.
const LOOK_AGAIN_MS = [60 * 60_000, 24 * 60 * 60_000];
const LOOKED_FOR_AT_ONCE = 500;
// Of the sums. A month has one for each Project and job, so this is enough for decades.
const MOST_SUMS = 10_000;

const JOBS = settingJob.members.map(({ value }) => value);

const { generation, keyMark, job, provider, model, effort, charge } = schema.tables.costs.validator.fields;
const requests = v.optional(v.number());

/** What was spent this month, and in each month before. A kind of provider that was never used isn't there. */
export const get = query({
  args: {},
  returns: v.object({
    // In UTC, such as "2027-01".
    month: v.string(),
    // For paid models on OpenRouter, in dollars.
    paid: v.optional(
      v.object({
        charge: v.number(),
        // The most expensive first. What wasn't for any Project has no name.
        projects: v.array(v.object({ project: v.optional(v.id("projects")), name: v.optional(v.string()), isDeleted: v.boolean(), charge: v.number() })),
        jobs: v.array(v.object({ job: settingJob, charge: v.number() })),
        // What the key was used for outside the app, if that is known.
        outside: v.optional(v.number()),
      }),
    ),
    // How many requests there were to free models on OpenRouter, and to Ollama.
    free: requests,
    ollama: requests,
    // How much of its allowances was used when that was last seen.
    claude: v.optional(v.object({ plan: v.optional(claudePlan) })),
    // The latest first.
    earlier: v.array(v.object({ month: v.string(), charge, free: requests, ollama: requests })),
  }),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const month = monthOf(Date.now());
    const all = await ctx.db.query("spending").withIndex("by_month", (q) => q.eq("owner", owner)).order("desc").take(MOST_SUMS);
    const now = all.filter((one) => one.month === month);
    const paid = now.filter(({ kind }) => kind === "paid");
    const settings = await settingsOf(ctx.db, owner);
    const outside = settings?.openRouterKey?.outside;
    const isUsed = (kind: Sum["kind"]) => all.some((one) => one.kind === kind);
    const requestsTo = (kind: Sum["kind"]) => (isUsed(kind) ? (total(now, kind, "requests") ?? 0) : undefined);
    const before = Map.groupBy(all.filter((one) => one.month !== month && one.kind !== "claude"), (one) => one.month);
    return {
      month,
      paid: isUsed("paid")
        ? {
            charge: total(now, "paid", "charge") ?? 0,
            projects: await byProject(ctx, paid, all),
            jobs: JOBS.map((job) => ({ job, charge: chargeIn(paid.filter((one) => one.job === job)) })),
            outside: outside?.month === month ? outside.charge : undefined,
          }
        : undefined,
      free: requestsTo("free"),
      ollama: requestsTo("ollama"),
      claude: hasClaude() && isUsed("claude") ? { plan: settings?.claudePlan } : undefined,
      earlier: [...before].map(([month, its]) => ({
        month,
        charge: total(its, "paid", "charge"),
        free: total(its, "free", "requests"),
        ollama: total(its, "ollama", "requests"),
      })),
    };
  },
});

const chargeIn = (sums: Sum[]) => sums.reduce((sum, { charge }) => sum + charge, 0);

/** What these come to for one kind of provider, if it was used. */
function total(sums: Sum[], kind: Sum["kind"], what: "charge" | "requests") {
  const its = sums.filter((one) => one.kind === kind);
  return its.length > 0 ? its.reduce((sum, one) => sum + one[what], 0) : undefined;
}

async function byProject({ db }: QueryCtx, paid: Sum[], all: Sum[]) {
  const found = [];
  for (const [project, its] of Map.groupBy(paid, (one) => one.project)) {
    const name = project && (await db.get(project))?.name;
    const lastName = name ?? all.find((one) => one.project === project && one.lastName !== undefined)?.lastName;
    found.push({ project, name: project && lastName, isDeleted: project !== undefined && name === undefined, charge: chargeIn(its) });
  }
  return found.toSorted((a, b) => b.charge - a.charge);
}

/** Has Claude Code say how much of the plan's allowances is used, which asks no model. If it can't, what was last seen stays. */
export const lookAtClaude = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const use: PlanUse | undefined = await planUse().catch(() => undefined);
    if (!use) throw new ConvexError({ code: "NOT_KNOWN", message: "Claude Code couldn't say how much of your allowance is used now." });
    await ctx.runMutation(internal.spending.noteClaude, { owner, ...use });
    return null;
  },
});

export const noteClaude = internalMutation({
  args: { owner: v.string(), ...claudePlan.omit("seenAt").fields },
  returns: v.null(),
  handler: async (ctx, { owner, ...use }) => {
    await changeSettings(ctx, owner, { claudePlan: { ...use, seenAt: Date.now() } });
    return null;
  },
});

/** Counts a request that a model has taken. What it is charged isn't known before its end. */
export const begin = internalMutation({
  args: { owner: v.string(), ...spentOn.fields, job, provider, model, effort, generation, keyMark },
  returns: v.id("costs"),
  handler: async (ctx, request) => {
    const cost = await ctx.db.insert("costs", request);
    await addUp(ctx, sure(await ctx.db.get(cost)), { requests: 1, charge: 0 });
    // Made now, because a restart can end the action, and what an action schedules after it was called off never runs.
    if (request.generation) await ctx.scheduler.runAfter(LOST_AFTER_MS, internal.spending.look, { cost, looks: 0 });
    return cost;
  },
});

/** Notes what a request was charged, once. */
export const settle = internalMutation({
  args: { cost: v.id("costs"), charge: v.number() },
  returns: v.null(),
  handler: async (ctx, { cost: id, charge }) => {
    const cost = sure(await ctx.db.get(id));
    if (cost.charge !== undefined) return null;
    await ctx.db.patch(id, { charge, generation: undefined });
    await addUp(ctx, cost, { requests: 0, charge });
    return null;
  },
});

/** Has OpenRouter asked soon what a request was charged that broke off. */
export const lookSoon = internalMutation({
  args: { cost: v.id("costs") },
  returns: v.null(),
  handler: async (ctx, { cost }) => {
    await ctx.scheduler.runAfter(COUNTED_AFTER_MS, internal.spending.look, { cost });
    return null;
  },
});

/** Asks OpenRouter what a request was charged, if that isn't known. With `looks`, it is asked again later if it can't say. */
export const look = internalAction({
  args: { cost: v.id("costs"), looks: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { cost, looks }) => {
    const open: { owner: string; generation: string } | null = await ctx.runQuery(internal.spending.unsettled, { cost });
    if (!open) return null;
    const charge = await chargeOf(open.generation);
    if (charge !== undefined) {
      await ctx.runMutation(internal.spending.settle, { cost, charge });
      // Until now it counted as use outside the app.
      await lookAtKey(ctx, open.owner).catch(() => undefined);
    } else if (looks !== undefined) await ctx.runMutation(internal.spending.lookLater, { cost, looks });
    return null;
  },
});

export const unsettled = internalQuery({
  args: { cost: v.id("costs") },
  returns: v.union(v.object({ owner: v.string(), generation: v.string() }), v.null()),
  handler: async (ctx, { cost }) => {
    const { owner, generation } = sure(await ctx.db.get(cost));
    return generation === undefined ? null : { owner, generation };
  },
});

export const lookLater = internalMutation({
  args: { cost: v.id("costs"), looks: v.number() },
  returns: v.null(),
  handler: async (ctx, { cost, looks }) => {
    const wait = LOOK_AGAIN_MS[looks];
    if (wait === undefined) await ctx.db.patch(cost, { generation: undefined });
    else await ctx.scheduler.runAfter(wait, internal.spending.look, { cost, looks: looks + 1 });
    return null;
  },
});

/** Makes the appointments again for the charges that aren't known yet. A second one does no harm. */
export async function carryOnLooking(ctx: MutationCtx) {
  const open = await ctx.db
    .query("costs")
    .withIndex("by_generation", (q) => q.gt("generation", undefined))
    .take(LOOKED_FOR_AT_ONCE);
  for (const { _id: cost } of open) await ctx.scheduler.runAfter(LOST_AFTER_MS, internal.spending.look, { cost, looks: 0 });
}

/** Keeps the name of a Project that is being deleted, for what was spent on it. */
export async function keepName(ctx: MutationCtx, { _id, name }: Doc<"projects">) {
  for await (const sum of ctx.db.query("spending").withIndex("by_project", (q) => q.eq("project", _id))) {
    await ctx.db.patch(sum._id, { lastName: name });
  }
}

/** What the app has spent this month with one key, known by its mark, in dollars. */
export async function spentWith({ db }: QueryCtx, owner: string, keyMark: string) {
  const sums = await db
    .query("spending")
    .withIndex("by_month", (q) => q.eq("owner", owner).eq("month", monthOf(Date.now())))
    .take(MOST_SUMS);
  return chargeIn(sums.filter((one) => one.keyMark === keyMark));
}

/** The month of a time in UTC, as OpenRouter counts them. */
export const monthOf = (time: number) => new Date(time).toISOString().slice(0, 7);

/** Adds to what the requests of one month, Project, job, kind of provider and key come to. */
async function addUp({ db }: MutationCtx, cost: Cost, more: Pick<Sum, "requests" | "charge">) {
  const { owner, project, keyMark } = cost;
  const its = { owner, month: monthOf(cost._creationTime), project, job: settingOf(cost.job), kind: kindOf(cost), keyMark };
  const sum = await db
    .query("spending")
    .withIndex("by_month", (q) => q.eq("owner", owner).eq("month", its.month).eq("project", project).eq("job", its.job).eq("kind", its.kind).eq("keyMark", keyMark))
    .unique();
  if (sum) await db.patch(sum._id, { requests: sum.requests + more.requests, charge: sum.charge + more.charge });
  else await db.insert("spending", { ...its, ...more });
}

/** Which of the three jobs a request belongs to. */
function settingOf(job: Cost["job"]): Infer<typeof settingJob> {
  if (job === "judging" || job === "photos") return "tutoring";
  return job === "careful_reading" ? "reading" : job;
}

function kindOf({ provider, model }: Cost): Sum["kind"] {
  if (provider === undefined) return "claude";
  if (provider === "ollama") return "ollama";
  return isFree({ provider, model }) ? "free" : "paid";
}
