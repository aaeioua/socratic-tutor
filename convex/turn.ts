/**
 * What a turn reads from the database and leaves in it. The decisions are in
 * policy.ts, the words in tutorPrompt.ts, and writing the reply in reply.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { bestText } from "./pageReading";
import { after, type Asked, JUST_TELL_ME, type OpenQuestion, partStates, type State } from "./policy";
import { type Judgement, judgementIn } from "./replyFormat";
import { freeTurnText, judgeText, type TaughtPage, turnText } from "./tutorPrompt";

// A Learner gives a few for each Part of a Concept, so this is only a limit on the work.
const MAX_RESULTS = 1000;
// A Concept has a few. More would leave no room for the Thread.
const MAX_PAGES = 40;
// Whatever the model makes of it.
const WANTS_ANSWER = new RegExp(`^${JUST_TELL_ME}[.!]*$`, "i");

/** What to save with the Learner's message when it is sent. */
export async function turnFor(ctx: QueryCtx, thread: Doc<"threads">, message: string) {
  const { lead } = thread;
  const concept = await conceptOf(ctx, thread);
  if (!concept) return { lead, sent: freeTurnText(lead, message), pagesOf: undefined };

  const opening = !(await hasPages(ctx, thread._id, concept._id));
  const state = await stateOf(ctx, thread, concept, { lead, opening });
  const pages = opening ? await pagesOf(ctx, concept) : undefined;
  return {
    lead,
    sent: turnText({ concept: inWords(concept), state, pages }, message),
    pagesOf: opening ? concept._id : undefined,
  };
}

/** What to ask about a message whose reply doesn't say how it was judged, or null if it doesn't matter. */
export async function judgeRequestFor(ctx: QueryCtx, message: Doc<"messages">, reply: Doc<"messages">) {
  const thread = (await ctx.db.get(message.thread))!;
  const concept = await conceptOf(ctx, thread);
  if (!concept || WANTS_ANSWER.test(message.shown)) return null;
  const state = await stateOf(ctx, thread, concept, stateThen(thread, message, reply));
  const before = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread._id).lt("n", message.n))
    .order("desc")
    .filter((q) => q.eq(q.field("role"), "tutor"))
    .first();
  return judgeText({ concept: inWords(concept), state }, { before: before?.shown, message: message.shown });
}

/** How the message was judged, if the reply has got that far or the message leaves no doubt. */
export function judgementOf(message: Doc<"messages">, reply: string): Judgement | undefined {
  const judgement = judgementIn(reply);
  if (!WANTS_ANSWER.test(message.shown)) return judgement;
  return { kind: "wants_answer", misjudged: judgement?.misjudged ?? false };
}

/** Brings the Thread and the log up to date with a message and the reply to it, once that has ended. */
export async function recordTurn(
  ctx: MutationCtx,
  message: Doc<"messages">,
  { reply, judged, ...turn }: {
    reply: Doc<"messages">;
    judged?: Judgement & { model: string };
    asked?: Asked;
    stopped?: boolean;
  },
) {
  const thread = (await ctx.db.get(message.thread))!;
  const concept = await conceptOf(ctx, thread);
  if (!concept) return;
  const state = await stateOf(ctx, thread, concept, stateThen(thread, message, reply));
  const { open, askedBack, taught, explained, result } = after(state, {
    ...turn,
    kind: judged?.kind,
    answer: message.shown,
  });
  await ctx.db.patch(thread._id, {
    openQuestion: open,
    askedBack,
    taught,
    ...(explained && { explained: [...new Set([...(thread.explained ?? []), explained])] }),
  });
  if (!result) return;
  await ctx.db.insert("log", {
    owner: thread.owner,
    project: thread.project,
    concept: concept._id,
    at: Date.now(),
    entry: { type: "result", ...result, model: judged!.model, message: reply._id },
  });
}

/** The Concept being taught, if the Thread has one that can be asked about. */
async function conceptOf(ctx: QueryCtx, thread: Doc<"threads">) {
  const concept = thread.concept && (await ctx.db.get(thread.concept));
  return concept && concept.parts.length > 0 ? concept : null;
}

/**
 * What held when a message was sent, which is what the reply went by. The Learner
 * may have changed who leads since, or answered in another Thread on the Concept.
 */
function stateThen({ lead, concept }: Doc<"threads">, message: Doc<"messages">, reply: Doc<"messages">) {
  return {
    // The empty reply was made in the same moment.
    until: reply._creationTime,
    lead: message.lead ?? lead,
    opening: message.pagesOf !== undefined && message.pagesOf === concept,
  };
}

async function stateOf(
  ctx: QueryCtx,
  { openQuestion, askedBack = false, taught, explained = [] }: Doc<"threads">,
  concept: Doc<"concepts">,
  { until = Infinity, ...then }: Pick<State, "lead" | "opening"> & { until?: number },
): Promise<State> {
  const log = await ctx.db
    .query("log")
    .withIndex("by_concept", (q) => q.eq("concept", concept._id))
    .order("desc")
    .take(MAX_RESULTS);
  const results = log
    .filter(({ _creationTime }) => _creationTime < until)
    .toReversed()
    .flatMap(({ entry }) => (entry.type === "result" ? [entry] : []));
  const ids = concept.parts.map(({ id }) => id);
  const states = partStates(ids, results, explained);
  const open: OpenQuestion | undefined =
    openQuestion && ids.includes(openQuestion.part) ? openQuestion : undefined;
  return { ...then, parts: ids.map((id, i) => ({ id, state: states[i]! })), open, askedBack, taught };
}

function inWords({ name, can, parts }: Doc<"concepts">) {
  return { name, can, parts: parts.map(({ text }) => text) };
}

/** Whether the model has been given the Concept's pages in this Thread. */
async function hasPages(ctx: QueryCtx, thread: Id<"threads">, concept: Id<"concepts">) {
  const sentWith = await ctx.db
    .query("messages")
    .withIndex("by_pages", (q) => q.eq("thread", thread).eq("pagesOf", concept))
    // One that waits isn't part of what the model gets.
    .filter((q) => q.neq(q.field("status"), "waiting"))
    .first();
  return sentWith !== null;
}

/** The pages that a Concept is taught from, with the best text there is now. */
async function pagesOf(ctx: QueryCtx, { quotes, taughtFrom }: Doc<"concepts">): Promise<TaughtPage[]> {
  const numbers = quotes.filter(({ source }) => source === taughtFrom).flatMap(({ pages }) => pages);
  const inOrder = [...new Set(numbers)].toSorted((a, b) => a - b).slice(0, MAX_PAGES);
  const pages = await Promise.all(
    inOrder.map((n) =>
      ctx.db
        .query("pages")
        .withIndex("by_source", (q) => q.eq("source", taughtFrom).eq("n", n))
        .unique(),
    ),
  );
  return pages.flatMap((page) => (page ? [{ printed: page.printed, text: bestText(page).text }] : []));
}
