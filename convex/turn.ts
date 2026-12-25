/**
 * What a turn reads from the database and leaves in it. The decisions are in
 * policy.ts, the words in tutorPrompt.ts, and writing the reply in reply.ts.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { lettersOf } from "./bookContents";
import { isTaught, newContents, tagsOf, taughtConcepts } from "./bookList";
import type { GivenPage } from "./citations";
import { sure } from "./checks";
import { historyOf } from "./history";
import type { History } from "./history";
import { bestText } from "./pageReading";
import { pageOf } from "./pages";
import { after, JUST_TELL_ME, partStates } from "./policy";
import type { Asked, OpenQuestion, State } from "./policy";
import { judgementIn } from "./replyFormat";
import type { Judgement } from "./replyFormat";
import { freeTurnText, holdsConceptPages, judgeText, movedText, noConceptText, SAME_CONCEPT, turnText } from "./tutorPrompt";
import type { TaughtPage } from "./tutorPrompt";

// A Learner gives a few for each Part of a Concept, so this is only a limit on the work.
const MAX_RESULTS = 1000;
// A Concept has a few. More would leave no room for the Thread.
const MAX_PAGES = 40;
// Whatever the model makes of it.
const WANTS_ANSWER = new RegExp(`^${JUST_TELL_ME}[.!]*$`, "i");

/** What to save with the Learner's message when it is sent. */
export async function turnFor(ctx: QueryCtx, thread: Doc<"threads">, message: string, history: History) {
  const { lead } = thread;
  const contents = await newContents(ctx, thread, history);
  const hasContents = contents !== undefined;
  const concept = await conceptOf(ctx, thread);
  if (!concept) {
    const sent = freeTurnText({ lead, contents }, message);
    return { lead, sent, hasContents, pagesOf: undefined, given: undefined };
  }

  const opening = !hasPages(history, concept._id);
  const state = await stateOf(ctx, thread, concept, { lead, opening });
  const pages = opening ? await conceptPages(ctx, concept) : undefined;
  return {
    lead,
    sent: turnText({ contents, concept: inWords(concept), state, pages: pages?.taught }, message),
    hasContents,
    pagesOf: opening ? concept._id : undefined,
    given: pages?.given,
  };
}

/**
 * What the tutor gets when it asks for the Concept of this name, in place of
 * replying to a message. The Thread moves there once the reply has ended.
 */
export async function moveTo(ctx: QueryCtx, thread: Doc<"threads">, message: Doc<"messages">, name: string) {
  const concepts = await taughtConcepts(ctx, thread.project);
  const concept = concepts.find((one) => plain(one.name) === plain(name));
  if (!concept) return { answer: noConceptText(name, concepts.map((one) => one.name)), given: [] };
  if (concept._id === thread.concept) return { answer: SAME_CONCEPT, given: [] };

  const lead = message.lead ?? thread.lead;
  const state = await stateOf(ctx, movedFrom(thread), concept, { lead, opening: true });
  const pages = hasPages(await historyOf(ctx, thread._id), concept._id) ? undefined : await conceptPages(ctx, concept);
  return {
    answer: movedText({ concept: inWords(concept), state, pages: pages?.taught }),
    given: pages?.given ?? [],
    pagesOf: concept._id,
  };
}

/** What a Thread keeps when it goes on to another Concept. The open question isn't part of that. */
function movedFrom(thread: Doc<"threads">): Doc<"threads"> {
  return { ...thread, openQuestion: undefined, askedBack: undefined, taught: undefined };
}

/** A Concept's name as a model may write it from memory. */
function plain(name: string) {
  return lettersOf(name.normalize("NFKD").replaceAll(/\\[a-zA-Z]+/g, ""));
}

/** What to ask about a message whose reply doesn't say how it was judged, or null if it doesn't matter. */
export async function judgeRequestFor(ctx: QueryCtx, message: Doc<"messages">, reply: Doc<"messages">) {
  const thread = await threadFor(ctx, reply);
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
  const thread = await threadFor(ctx, reply);
  const concept = await conceptOf(ctx, thread);
  if (!concept) return;
  const state = await stateOf(ctx, thread, concept, stateThen(thread, message, reply));
  const { open, askedBack, taught, explained, result } = after(state, {
    ...turn,
    kind: judged?.kind,
    answer: message.shown,
  });
  await ctx.db.patch(thread._id, {
    // Only if it moved there, because the Learner may have chosen another meanwhile.
    ...(reply.pagesOf && { concept: reply.pagesOf }),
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
    entry: { type: "result", ...result, model: sure(judged).model, message: reply._id },
  });
}

/** The Concept being taught, if the Thread has one that can be asked about. */
async function conceptOf(ctx: QueryCtx, thread: Doc<"threads">) {
  const concept = thread.concept && (await ctx.db.get(thread.concept));
  return concept && isTaught(concept) ? concept : null;
}

/** The Thread as a reply goes on from it, which may have moved to another Concept first. */
export async function threadFor(ctx: QueryCtx, { thread: id, pagesOf }: Doc<"messages">): Promise<Doc<"threads">> {
  const thread = sure(await ctx.db.get(id));
  return pagesOf ? { ...movedFrom(thread), concept: pagesOf } : thread;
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
    opening: concept !== undefined && [message.pagesOf, reply.pagesOf].includes(concept),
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
  return { ...then, parts: ids.map((id, i) => ({ id, state: sure(states[i]) })), open, askedBack, taught };
}

function inWords({ name, can, parts }: Doc<"concepts">) {
  return { name, can, parts: parts.map(({ text }) => text) };
}

/** Whether the model has been given the Concept's pages in this Thread. */
function hasPages({ restart, messages }: History, concept: Id<"concepts">) {
  return restart?.pagesOf === concept || messages.some((message) => isWithPages(message, concept));
}

/** Whether the Concept's pages went to the model with a message, or with what was looked up for it. */
function isWithPages({ role, pagesOf, lookups = [] }: Doc<"messages">, concept: Id<"concepts">) {
  if (pagesOf !== concept) return false;
  // A Thread that comes back to a Concept doesn't get them again.
  return role === "learner" || lookups.some(({ by, answer }) => by === "concept" && holdsConceptPages(answer));
}

/** The pages of the Concept being taught, if the model has been given them in this Thread. */
export async function pagesHad(ctx: QueryCtx, thread: Doc<"threads">, history: History) {
  const concept = await conceptOf(ctx, thread);
  if (!concept || !hasPages(history, concept._id)) return undefined;
  const isWith = (message: Doc<"messages">) => isWithPages(message, concept._id);
  return { concept, isWith, ...(await conceptPages(ctx, concept)) };
}

/** A Concept's pages as the tutor gets them, and which those are. */
async function conceptPages(ctx: QueryCtx, concept: Doc<"concepts">) {
  const pages = await pagesOf(ctx, concept);
  return { taught: await asTaught(ctx, concept.project, pages), given: pages.map(asGiven) };
}

/** The pages that a Concept is taught from. */
async function pagesOf(ctx: QueryCtx, { quotes, taughtFrom }: Doc<"concepts">) {
  const numbers = quotes.filter(({ source }) => source === taughtFrom).flatMap(({ pages }) => pages);
  const inOrder = [...new Set(numbers)].toSorted((a, b) => a - b).slice(0, MAX_PAGES);
  const pages = await Promise.all(inOrder.map((n) => pageOf(ctx, taughtFrom, n)));
  return pages.flatMap((page) => (page ? [page] : []));
}

/** The pages that went to the model in a Thread with these, to check Citations against. */
export async function pagesGiven(
  ctx: QueryCtx,
  thread: Id<"threads">,
  sentWith: Pick<Doc<"messages">, "given" | "pagesOf">[],
): Promise<GivenPage[]> {
  const { project } = sure(await ctx.db.get(thread));
  const tagOf = await tagsOf(ctx, project);
  const given = await Promise.all(
    sentWith.map(async ({ given, pagesOf: concept }) => {
      if (given || !concept) return given ?? [];
      // It was sent before the app kept a list.
      const taught = await ctx.db.get(concept);
      return taught ? (await pagesOf(ctx, taught)).map(asGiven) : [];
    }),
  );
  const once = new Map(given.flat().map((one) => [`${one.source} ${one.page}`, one]));
  const pages = await Promise.all([...once.values()].map(({ source, page }) => pageOf(ctx, source, page)));
  return pages.flatMap((page) => {
    if (!page) return [];
    const { source, n, printed, text, vision } = page;
    return [{ source, tag: tagOf(source), n, printed, texts: vision ? [vision.text, text] : [text] }];
  });
}

/** Pages as the tutor gets them, with the best text there is now. */
export async function asTaught(ctx: QueryCtx, project: Id<"projects">, pages: Doc<"pages">[]): Promise<TaughtPage[]> {
  const tagOf = await tagsOf(ctx, project);
  return pages.map((page) => ({ tag: tagOf(page.source), printed: page.printed, text: bestText(page).text }));
}

export function asGiven({ source, n }: Doc<"pages">) {
  return { source, page: n };
}
