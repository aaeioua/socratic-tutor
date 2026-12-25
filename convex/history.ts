/**
 * How much of a Thread the model gets. That is all of it, until it gets too long:
 * restart.ts then puts a text in place of its older messages. From there on, it is
 * only added to again.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { tokensIn } from "./model";
import type { ModelMessage } from "./model";
import { judgeLine, judgementIn } from "./replyFormat";
import { SYSTEM } from "./tutorPrompt";

const MAX_MESSAGES = 1000;

export type History = {
  // The last one, if there has been any.
  restart: Doc<"restarts"> | null;
  // Those that the model gets as they were, oldest first.
  messages: Doc<"messages">[];
};

/** What the model has of a Thread before the message in this place, or all of it. */
export async function historyOf(ctx: QueryCtx, thread: Id<"threads">, before = Infinity): Promise<History> {
  const restart = await ctx.db
    .query("restarts")
    .withIndex("by_thread", (q) => q.eq("thread", thread))
    .order("desc")
    .first();
  const messages = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread).gte("n", restart?.from ?? 0))
    .order("desc")
    .take(MAX_MESSAGES);
  // One that waits isn't part of what the model gets.
  const had = messages.filter(({ n, status }) => n < before && status !== "waiting");
  return { restart, messages: had.toReversed() };
}

/** The same in the words that go to the model. */
export function asSent({ restart, messages }: { restart: { text: string } | null; messages: Doc<"messages">[] }) {
  const sent = messages.flatMap((message): ModelMessage[] => {
    const { role, sent, judged } = message;
    const isWhole = role === "learner" || judgementIn(sent);
    // One reply without the line teaches the model to leave it out from then on.
    const line = judgeLine({ kind: judged?.kind ?? "other", misjudged: false });
    return [...lookupsOf(message), { role, text: isWhole ? sent : `${line}\n${sent}` }];
  });
  const [first, ...others] = sent;
  return restart && first ? [{ ...first, text: `${restart.text}\n\n${first.text}` }, ...others] : sent;
}

/** What was looked up before a reply, as the model said and was told it. */
export function lookupsOf({ lookups = [] }: Doc<"messages">): ModelMessage[] {
  return lookups.flatMap(({ asked, answer }) => [
    { role: "tutor", text: asked },
    { role: "learner", text: answer },
  ]);
}

/** About how many tokens a request with these messages takes. */
export function sizeOf(messages: ModelMessage[]) {
  return tokensIn([SYSTEM, ...messages.map(({ text }) => text)]);
}
