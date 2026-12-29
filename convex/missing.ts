/**
 * The offer that the app makes under a reply, when the Learner asked about something that isn't on their map: to add
 * it, or to start the Chapter that covers it. The tutor only names it, in the hidden line of its reply. What the
 * Learner answers is taken in offers.ts.
 */
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { readyBooks } from "./bookList";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import type { Citation } from "./citations";
import { conceptsOf } from "./concepts";
import { conceptsJob, isOver, isStarted, problemOf } from "./jobs";
import { conceptNow } from "./merges";
import type { Missing } from "./replyFormat";
import { problem } from "./schema";
import { plainName } from "./turn";

// A title in the contents list has its page after it, which a model may copy.
const PAGE_AFTER = /\s*\(p\. [^)]*\)$/;
// It often leaves this out.
const NUMBER_BEFORE = /^(?:chapter\s+)?\d+[.:]?\s+/i;

/** An offer as the Learner sees it, with what came of it. */
export const offerShown = v.object({
  state: v.union(
    // They can say yes or no. If a yes came to nothing before, `problem` says why.
    v.literal("add"),
    // The same, but a yes starts the Chapter.
    v.literal("start"),
    v.literal("started"),
    v.literal("adding"),
    v.literal("added"),
    // It was there already, maybe under another name.
    v.literal("on_map"),
    // It was there, and the Learner has deleted it.
    v.literal("deleted"),
  ),
  idea: v.string(),
  problem: v.optional(problem),
  chapter: v.optional(v.object({ _id: v.id("chapters"), title: v.string(), thread: v.optional(v.id("threads")) })),
  concept: v.optional(v.object({ _id: v.id("concepts"), name: v.string() })),
});

/** Has a reply that ended make the offer, unless there is nothing to offer. */
export async function makeOffer(ctx: MutationCtx, reply: Doc<"messages">, { idea, chapter: title }: Missing, citations: Citation[]) {
  const thread = await ctx.db.get(reply.thread);
  // Nothing is asked in a Review but what it is about.
  if (!thread || thread.review || isAmong(thread.answeredOffers, idea)) return;
  if (isAmong((await conceptsOf(ctx, thread.project)).map(({ name }) => name), idea)) return;
  const covering = title === undefined ? undefined : await chapterCalled(ctx, thread.project, title, citations);
  const job = covering ? await conceptsJob(ctx, covering._id) : null;
  // Its Concepts are on their way, and this may be one of them.
  if (covering && isStarted(job) && job && !isOver(job)) return;
  // If they were found for the whole book, this isn't one of them, and starting it wouldn't bring it.
  const isToStart = covering !== undefined && !isStarted(job) && !covering.conceptsFound;

  const earlier = await openOffers(ctx, thread._id, idea);
  for (const one of earlier) if ((await offerOf(ctx, one))?.state === "adding") return;
  // The offer moves here from an earlier reply.
  for (const { _id } of earlier) await ctx.db.patch(_id, { offer: undefined });
  await ctx.db.patch(reply._id, { offer: { idea, ...(isToStart && { chapter: covering._id }) } });
}

function isAmong(names: string[] = [], idea: string) {
  return names.some((name) => plainName(name) === plainName(idea));
}

/** The Chapter of this title. If several have it, the one in the Source that the reply cites, and none if that doesn't tell. */
async function chapterCalled(ctx: QueryCtx, project: Id<"projects">, title: string, citations: Citation[]) {
  const plainTitle = (one: string) => plainName(one.trim().replace(PAGE_AFTER, "").replace(NUMBER_BEFORE, ""));
  const all = await Promise.all((await readyBooks(ctx, project)).map(({ source }) => chaptersOf(ctx, source._id)));
  const called = all.flat().filter((one) => one.kind === "chapter" && plainTitle(one.title) === plainTitle(title));
  const cited = called.filter(({ source }) => citations.some((one) => one.source === source));
  const [found, ...others] = called.length > 1 ? cited : called;
  return others.length > 0 ? undefined : found;
}

/** The offers of the same in a Thread that the Learner hasn't answered with no and that nothing has come of yet. */
async function openOffers(ctx: QueryCtx, thread: Id<"threads">, idea: string) {
  const messages = ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread))
    .filter((q) => q.neq(q.field("offer"), undefined));
  const open: Doc<"messages">[] = [];
  for await (const message of messages) {
    const { offer } = message;
    if (offer && !offer.declined && !offer.found && isAmong([offer.idea], idea)) open.push(message);
  }
  return open;
}

/** Has the same not offered again in a Thread, because the Learner has answered. An edit of their message doesn't change that. */
export async function keepAnswer(ctx: MutationCtx, id: Id<"threads">, idea: string) {
  const { answeredOffers = [] } = sure(await ctx.db.get(id));
  await ctx.db.patch(id, { answeredOffers: [...new Set([...answeredOffers, idea])] });
}

/** The offer under a reply as it stands now, or undefined if there is none, or none any more. */
export async function offerOf(ctx: QueryCtx, { offer, thread }: Doc<"messages">): Promise<Infer<typeof offerShown> | undefined> {
  if (!offer || offer.declined) return undefined;
  const { idea, found } = offer;
  if (found) {
    const saved = await ctx.db.get(found.concept);
    if (!saved) return undefined;
    const { _id, name, deleted } = await conceptNow(ctx, saved);
    return { state: deleted ? "deleted" : found.isNew ? "added" : "on_map", idea, concept: { _id, name } };
  }
  const job = offer.job ? await ctx.db.get(offer.job) : null;
  if (job && !isOver(job)) return { state: "adding", idea };
  const chapter = offer.chapter && (await ctx.db.get(offer.chapter));
  const wasStarted = chapter && isStarted(await conceptsJob(ctx, chapter._id));
  if (!chapter || (!wasStarted && chapter.conceptsFound)) return { state: "add", idea, problem: problemOf(job) };

  const { _id, title } = chapter;
  if (!wasStarted) return { state: "start", idea, chapter: { _id, title } };
  const { project } = (await ctx.db.get(thread)) ?? {};
  const itsThread =
    project &&
    (await ctx.db
      .query("threads")
      .withIndex("by_chapter", (q) => q.eq("project", project).eq("chapter", _id))
      .first());
  return { state: "started", idea, chapter: { _id, title, thread: itsThread?._id } };
}
