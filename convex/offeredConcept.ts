/**
 * What a job that adds a Concept from a Thread reads, and what it puts on the map. The request to the model is made in
 * addOffered.ts, and its words are in offerPrompt.ts. The Learner waits for it with the offer in view, so it isn't tried again unless they ask.
 */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import { addDrafted, draftedConcept, draftedLink, mapFor, mapGiven, nearLimit } from "./draftedMap";
import { messageFor } from "./history";
import { attempt, endJob, failJob, pauseBook, requireAddition } from "./jobs";
import { keepAnswer } from "./missing";
import { pageOf } from "./pages";
import { problem } from "./schema";
import { stillTaughtFrom } from "./taughtFrom";
import { asTaught } from "./turn";

const page = v.object({ tag: v.optional(v.string()), printed: v.string(), heading: v.optional(v.string()), text: v.string() });

/** What the Learner asked, what the tutor said with the pages that it cited, and the map. Null if the reply is gone. */
export const work = internalQuery({
  args: attempt,
  returns: v.union(
    v.object({ idea: v.string(), question: v.string(), answer: v.string(), pages: v.array(page), map: mapGiven }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const { project, task } = await requireAddition(ctx, args);
    const reply = await ctx.db.get(task.reply);
    if (!reply?.offer) return null;
    const pages = await Promise.all((await quotesFrom(ctx, reply)).map(({ source, pages: [n] }) => pageOf(ctx, source, sure(n))));
    return {
      idea: reply.offer.idea,
      question: (await messageFor(ctx, reply)).shown,
      answer: reply.shown,
      pages: await asTaught(ctx, project, pages.filter((one) => one !== null)),
      map: await mapFor(ctx, project),
    };
  },
});

/** Ends a job whose reply is gone, because the Learner edited their message or deleted the Thread. */
export const drop = internalMutation({
  args: attempt,
  returns: v.null(),
  handler: async (ctx, args) => {
    await endJob(ctx, await requireAddition(ctx, args));
    return null;
  },
});

/** Leaves the offer as it was, with the reason. */
export const fail = internalMutation({
  args: { ...attempt.fields, problem, nearLimit },
  returns: v.null(),
  handler: async (ctx, { problem, nearLimit, ...args }) => {
    const job = await requireAddition(ctx, args);
    if (nearLimit) await pauseBook(ctx, job, nearLimit);
    await failJob(ctx, job, problem);
    return null;
  },
});

export const finish = internalMutation({
  args: {
    ...attempt.fields,
    addition: v.union(
      v.object({ matched: v.id("concepts") }),
      v.object({ concept: draftedConcept, links: v.array(draftedLink) }),
    ),
    nearLimit,
  },
  returns: v.null(),
  handler: async (ctx, { addition, nearLimit, ...args }) => {
    const job = await requireAddition(ctx, args);
    if (nearLimit) await pauseBook(ctx, job, nearLimit);
    const reply = await ctx.db.get(job.task.reply);
    if (reply?.offer) {
      const found = "matched" in addition
        ? { concept: addition.matched, isNew: false }
        : { concept: await add(ctx, job, reply, addition), isNew: true };
      await ctx.db.patch(reply._id, { offer: { ...reply.offer, found } });
      await keepAnswer(ctx, reply.thread, reply.offer.idea);
    }
    await endJob(ctx, job);
    return null;
  },
});

type New = { concept: (typeof draftedConcept)["type"]; links: (typeof draftedLink)["type"][] };

async function add(ctx: MutationCtx, job: Pick<Doc<"jobs">, "owner" | "project">, reply: Doc<"messages">, { concept, links }: New) {
  const quotes = await quotesFrom(ctx, reply);
  const taughtFrom = await stillTaughtFrom(ctx, undefined, quotes);
  const [made] = await addDrafted(ctx, job, [concept], links, { quotes, taughtFrom, fromThread: true });
  return sure(made);
}

/** The pages that a reply cites, as those of a Concept, each once. A page outside every Chapter can't be one. */
export async function quotesFrom(ctx: QueryCtx, { citations = [] }: Doc<"messages">): Promise<Doc<"concepts">["quotes"]> {
  const once = new Map(citations.map((one) => [`${one.source} ${one.page}`, one]));
  const quotes = await Promise.all(
    [...once.values()].map(async ({ source, page, words, found }) => {
      if (!(await ctx.db.get(source))) return [];
      const chapter = (await chaptersOf(ctx, source)).find(({ firstPage, lastPage }) => firstPage <= page && page <= lastPage);
      return chapter ? [{ source, chapter: chapter._id, ...(found && { page }), words, pages: [page] }] : [];
    }),
  );
  return quotes.flat();
}
