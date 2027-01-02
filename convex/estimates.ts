/**
 * What a Chapter or a whole book will roughly cost, before the Learner starts it: dollars for a paid model on OpenRouter,
 * and requests for a free one or for Ollama. For Claude it only says that Claude is asked. Working it out asks no model.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { longestStretch } from "./chapterConcepts";
import { chaptersOf, countToReadAgain } from "./chapters";
import { conceptsJob, isStarted, pagesWithJob, readingBy } from "./jobs";
import { daysFor, isFree } from "./freeModels";
import { hasPages } from "./kinds";
import { hasClaude, tokensIn } from "./model";
import type { Which } from "./model";
import { pricedModelFor } from "./modelSettings";
import type { Place } from "./modelSettings";
import { requireChapter, requireOwner, requireSource } from "./owner";
import { cap } from "./schema";
import type { price } from "./schema";
import { settingsOf } from "./settings";
import { capLeft, leftForWaiting } from "./spendingLimit";
import { chaptersLeft, pagesLeft } from "./wholeBook";

// Of a page in the 41-page Chapter below. It stands in for the length of a Chapter that was found before the app kept that.
const PAGE_LENGTH = 2300;
// What a request for Concepts has beside the Chapter: the rules, the outline and some Concepts on the map, in characters.
const BESIDE = 10_000;
// What a model writes and thinks for each stretch of a Chapter, in tokens. With that, a Chapter of 41 pages and 95,000
// characters comes to the $0.27 that it cost on Sonnet 5.6.
const WRITTEN_A_STRETCH = 18_500;
const REQUESTS_A_STRETCH = 2;
// The instructions for reading a page, in characters, and what a model writes and thinks for one, in tokens. With that, a
// page comes to the $0.002 that it cost on Haiku 5.5.
const BESIDE_A_PAGE = 900;
const WRITTEN_A_PAGE = 3500;
// Most models take about five times as much for what they write. It only says how Chapters compare, where there are real costs but no price.
const USUAL_PRICE: Price = { input: 1, output: 5 };
// The latest requests that real costs are taken from, and the latest Chapters among those.
const MOST_COSTS = 200;
const MOST_CHAPTERS = 10;
// Of one Chapter.
const MOST_REQUESTS = 100;

type Price = Infer<typeof price>;
type Chapter = Doc<"chapters">;
type Job = "concept_map" | "reading" | "careful_reading";

const ofJob = v.union(v.literal("concept_map"), v.literal("reading"));
const requests = v.number();
const cost = v.union(
  // In dollars, if a price is known.
  v.object({ job: ofJob, kind: v.literal("paid"), charge: v.optional(v.number()) }),
  v.object({ job: ofJob, kind: v.literal("free"), requests }),
  v.object({ job: ofJob, kind: v.literal("ollama"), requests }),
  v.object({ job: ofJob, kind: v.literal("claude") }),
);
const estimate = v.object({
  // For each job that asks a model, because each can have another one. None if nothing is left to do.
  costs: v.array(cost),
  // On about how many days, if that is known, where there are only so many free requests a day.
  days: v.optional(v.number()),
});
/** For work that leaves the last of a spending limit to tutoring. */
const estimateForBook = estimate.extend({
  // Of the limit on the key that pays, if it has one.
  cap: v.optional(cap.pick("limit", "left", "period")),
  // It takes more than it may use of that.
  willPause: v.boolean(),
});

type Estimate = Infer<typeof estimate>;
type EstimateForBook = Infer<typeof estimateForBook>;

/** For starting a Chapter: finding its Concepts and reading its pages. Nothing of that is done twice. */
export const start = query({
  args: { chapter: v.id("chapters") },
  returns: estimate,
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const chapter = await requireChapter(ctx, owner, args.chapter);
    return await toStart(ctx, await requireSource(ctx, owner, chapter.source), chapter, await ratesFor(ctx, owner, chapter.source));
  },
});

/** The same for every Chapter of a Source that wasn't started. */
export const starts = query({
  args: { source: v.id("sources") },
  returns: v.array(estimate.extend({ chapter: v.id("chapters") })),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const source = await requireSource(ctx, owner, args.source);
    const rates = await ratesFor(ctx, owner, source._id);
    const found = [];
    for (const chapter of await chaptersOf(ctx, source._id)) {
      if (chapter.kind !== "chapter") continue;
      found.push({ chapter: chapter._id, ...(await toStart(ctx, source, chapter, rates)) });
    }
    return found.filter(({ costs }) => costs.length > 0);
  },
});

/** For each of the two buttons that do a whole book. There is none for its pages until the app has counted them. */
export const wholeBook = query({
  args: { source: v.id("sources") },
  returns: v.object({ chapters: estimateForBook, pages: v.optional(estimateForBook) }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const source = await requireSource(ctx, owner, args.source);
    const rates = await ratesFor(ctx, owner, source._id);
    const left = new Set((await chaptersLeft(ctx, source._id)).map(({ _id }) => _id));
    const chapters = (await chaptersOf(ctx, source._id)).filter(({ _id }) => left.has(_id));
    const pages = await pagesLeft(ctx, source);
    return {
      chapters: await withCap(ctx, owner, rates.concepts(chapters)),
      pages: pages && (await withCap(ctx, owner, rates.pages(pages.length))),
    };
  },
});

/** For finding a Chapter's Concepts again. */
export const findAgain = query({
  args: { chapter: v.id("chapters") },
  returns: estimate,
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const chapter = await requireChapter(ctx, owner, args.chapter);
    const rates = await ratesFor(ctx, owner, chapter.source);
    return await inAll(ctx, owner, [rates.concepts([chapter])]);
  },
});

/** For reading a Chapter's pages again, by the model for pages or by the one for tutoring. */
export const readAgain = query({
  args: { chapter: v.id("chapters"), stronger: v.boolean() },
  returns: estimate,
  handler: async (ctx, { stronger, ...args }) => {
    const owner = await requireOwner(ctx);
    const chapter = await requireChapter(ctx, owner, args.chapter);
    const rates = await ratesFor(ctx, owner, chapter.source, readingBy(stronger));
    return await inAll(ctx, owner, [rates.pages((await countToReadAgain(ctx, chapter)).pages)]);
  },
});

type Cost = Infer<typeof cost>;
type Rates = Awaited<ReturnType<typeof ratesFor>>;

async function toStart(ctx: QueryCtx, source: Doc<"sources">, chapter: Chapter, rates: Rates): Promise<Estimate> {
  const job = await conceptsJob(ctx, chapter._id);
  if (isStarted(job)) return { costs: [] };
  // What the button for the whole book has found or is to find isn't asked for again.
  const concepts = !job || job.status === "failed" ? rates.concepts([chapter]) : undefined;
  return await inAll(ctx, source.owner, [concepts, rates.pages(await countToRead(ctx, source, chapter))]);
}

/** How many of a Chapter's pages starting it has read. Until the app has looked which need it, all of them may. */
async function countToRead(ctx: QueryCtx, { _id, kind, pagesToRead }: Doc<"sources">, { firstPage, lastPage }: Chapter) {
  if (!hasPages(kind)) return 0;
  const given = new Set(await pagesWithJob(ctx, _id, firstPage, lastPage));
  const all = pagesToRead?.filter((page) => page >= firstPage && page <= lastPage) ?? Array.from({ length: lastPage - firstPage + 1 }, (_, i) => firstPage + i);
  return all.filter((page) => !given.has(page)).length;
}

async function inAll(ctx: QueryCtx, owner: string, costs: (Cost | undefined)[]): Promise<Estimate> {
  const asked = costs.filter((one) => one !== undefined);
  const free = asked.reduce((sum, one) => sum + (one.kind === "free" ? one.requests : 0), 0);
  const day = (await settingsOf(ctx.db, owner))?.openRouterKey?.free;
  return { costs: asked, days: free > 0 && day ? daysFor(free, day, Date.now()) : undefined };
}

async function withCap(ctx: QueryCtx, owner: string, cost: Cost | undefined): Promise<EstimateForBook> {
  const all = await inAll(ctx, owner, [cost]);
  const cap = (await settingsOf(ctx.db, owner))?.openRouterKey?.cap;
  if (cost?.kind !== "paid" || !cap) return { ...all, willPause: false };
  const now = Date.now();
  const { limit, period } = cap;
  return { ...all, cap: { limit, period, left: capLeft(cap, now) }, willPause: (cost.charge ?? 0) > leftForWaiting(cap, now) };
}

/** What Chapters and pages of a Source take, by the models that its Project has for them now. */
async function ratesFor(ctx: QueryCtx, owner: string, source: Id<"sources">, readBy: Job = "reading") {
  const { project } = await requireSource(ctx, owner, source);
  const place = { owner, project };
  const [mapper, reader] = [await pricedModelFor(ctx, place, "concept_map"), await pricedModelFor(ctx, place, readBy)];
  const aChapter = mapper && (await dollarsForChapters(ctx, place, mapper));
  const aPage = reader && (await dollarsForPage(ctx, place, readBy, reader));
  return {
    concepts(chapters: Chapter[]): Cost | undefined {
      if (!mapper || chapters.length === 0) return undefined;
      const { which } = mapper;
      const requests = chapters.reduce((sum, one) => sum + stretchesOf(one, which) * REQUESTS_A_STRETCH, 0);
      return costOf("concept_map", which, requests, aChapter && chapters.reduce((sum, one) => sum + aChapter(one), 0));
    },
    pages(count: number): Cost | undefined {
      if (!reader || count === 0) return undefined;
      return costOf("reading", reader.which, count, aPage && count * aPage);
    },
  };
}

function costOf(job: Cost["job"], which: Which, requests: number, charge: number | null | undefined): Cost | undefined {
  if (which.provider === undefined) return hasClaude() ? { job, kind: "claude" } : undefined;
  if (which.provider === "ollama") return { job, kind: "ollama", requests };
  return isFree(which) ? { job, kind: "free", requests } : { job, kind: "paid", charge: charge ?? undefined };
}

type Priced = { which: Which; price?: Price };

/** How to work out what finding a Chapter's Concepts costs: from what it did for others, or else from the listed price. Undefined if neither is known. */
async function dollarsForChapters(ctx: QueryCtx, { owner }: Place, { which, price }: Priced) {
  const byPrice = (chapter: Chapter) => listedFor(chapter, which, price ?? USUAL_PRICE);
  const done = isPaid(which) ? await chaptersDone(ctx, owner, which) : [];
  const [real, listed] = [done.reduce((sum, { charge }) => sum + charge, 0), done.reduce((sum, { chapter }) => sum + byPrice(chapter), 0)];
  if (listed > 0) return (chapter: Chapter) => (byPrice(chapter) * real) / listed;
  return price && byPrice;
}

/** The latest Chapters that this model alone found the Concepts of, at this effort, with what that was charged. */
async function chaptersDone(ctx: QueryCtx, owner: string, which: Which) {
  const works = new Set((await latestCosts(ctx, owner, "concept_map", which)).flatMap(({ work, chapter }) => (work && chapter ? [work] : [])));
  const done: { chapter: Chapter; charge: number }[] = [];
  for (const work of works) {
    if (done.length === MOST_CHAPTERS) break;
    const job = await ctx.db.get(work);
    if (job?.status !== "done" || job.task.kind !== "find_concepts") continue;
    const chapter = await ctx.db.get(job.task.chapter);
    const costs = await ctx.db.query("costs").withIndex("by_work", (q) => q.eq("work", work)).take(MOST_REQUESTS);
    const isWhole = costs.every(({ charge, provider, model, effort }) => charge !== undefined && provider === which.provider && model === which.model && effort === which.effort);
    if (chapter && isWhole) done.push({ chapter, charge: costs.reduce((sum, { charge = 0 }) => sum + charge, 0) });
  }
  return done;
}

/** What reading a page costs: what it did for others, with those that had to be read twice, or else by the listed price. */
async function dollarsForPage(ctx: QueryCtx, { owner }: Place, job: Job, { which, price }: Priced) {
  const costs = isPaid(which) ? (await latestCosts(ctx, owner, job, which)).filter(({ charge, work }) => charge !== undefined && work) : [];
  const pages = new Set(costs.map(({ work }) => work)).size;
  if (pages > 0) return costs.reduce((sum, { charge = 0 }) => sum + charge, 0) / pages;
  return price && tokensIn([" ".repeat(BESIDE_A_PAGE)], 1) * price.input + WRITTEN_A_PAGE * price.output;
}

function latestCosts({ db }: QueryCtx, owner: string, job: Job, { provider, model, effort }: Which) {
  return db
    .query("costs")
    .withIndex("by_model", (q) => q.eq("owner", owner).eq("job", job).eq("provider", provider).eq("model", model).eq("effort", effort))
    .order("desc")
    .take(MOST_COSTS);
}

const isPaid = (which: Which) => which.provider === "openrouter" && !isFree(which);

function listedFor(chapter: Chapter, which: Which, { input, output }: Price) {
  const stretches = stretchesOf(chapter, which);
  const asked = tokensIn([" ".repeat(lengthOf(chapter) + stretches * BESIDE)], 0);
  return asked * input + stretches * WRITTEN_A_STRETCH * output;
}

/** In how many requests for Concepts a Chapter goes, which depends on the model's context. */
function stretchesOf(chapter: Chapter, { context }: Which) {
  return Math.max(1, Math.ceil(lengthOf(chapter) / longestStretch(context, BESIDE)));
}

const lengthOf = ({ length, firstPage, lastPage }: Chapter) => length ?? (lastPage - firstPage + 1) * PAGE_LENGTH;
