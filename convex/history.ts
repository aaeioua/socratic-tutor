/**
 * How much of a Thread the model gets. That is all of it, until it gets too long:
 * restart.ts then puts a text in place of its older messages. From there on, it is
 * only added to again.
 */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { onceEach } from "./figures";
import type { PagePicture } from "./figures";
import { tokensIn } from "./model";
import type { ModelMessage } from "./model";
import { judgeLine, judgementIn } from "./replyFormat";
import { SYSTEM } from "./tutorPrompt";

const MAX_MESSAGES = 1000;

/** A message as it goes to the model, but with which pages it has as pictures and the files of its photos in place of the images. */
export type SentMessage = Pick<ModelMessage, "role" | "text"> & { pictures?: PagePicture[]; photos?: Id<"_storage">[] };

export type History = {
  // The last one, if there has been any.
  restart: Doc<"restarts"> | null;
  // Those that the model gets as they were, oldest first.
  messages: Doc<"messages">[];
};

/** What the model has of a Thread, or had of it when this reply was begun. */
export async function historyOf(
  ctx: QueryCtx,
  thread: Id<"threads">,
  reply: Pick<Doc<"messages">, "n" | "_creationTime"> = { n: Infinity, _creationTime: Infinity },
): Promise<History> {
  const restart = await ctx.db
    .query("restarts")
    .withIndex("by_thread", (q) => q.eq("thread", thread).lte("_creationTime", reply._creationTime))
    .order("desc")
    .first();
  const messages = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", thread).gte("n", restart?.from ?? 0).lt("n", reply.n))
    .order("desc")
    .take(MAX_MESSAGES);
  // One that waits isn't part of what the model gets.
  const had = messages.filter(({ status }) => status !== "waiting");
  return { restart, messages: had.toReversed() };
}

/** The message that a reply answers. */
export async function messageFor(ctx: QueryCtx, reply: Doc<"messages">) {
  const message = await ctx.db
    .query("messages")
    .withIndex("by_thread", (q) => q.eq("thread", reply.thread).lt("n", reply.n))
    .order("desc")
    .first();
  return sure(message);
}

/** What the model has, in the words that go to it, with the pictures and photos of each message. */
export function asSent({ restart, messages }: { restart: Pick<Doc<"restarts">, "text" | "pictures"> | null; messages: Doc<"messages">[] }) {
  const sent = messages.flatMap((message): SentMessage[] => {
    const { role, sent, judged, pictures, photos } = message;
    const isWhole = role === "learner" || judgementIn(sent);
    // One reply without the line teaches the model to leave it out from then on.
    const line = judgeLine({ kind: judged?.kind ?? "other", misjudged: false });
    return [...lookupsOf(message), { role, text: isWhole ? sent : `${line}\n${sent}`, ...(pictures && { pictures }), ...(photos && { photos }) }];
  });
  const [first, ...others] = sent;
  if (!restart || !first) return sent;
  const pictures = onceEach([...(restart.pictures ?? []), ...(first.pictures ?? [])]);
  return [{ ...first, text: `${restart.text}\n\n${first.text}`, ...(pictures && { pictures }) }, ...others];
}

/** What was looked up before a reply, as the model said and was told it. */
export function lookupsOf({ lookups = [] }: Doc<"messages">): SentMessage[] {
  return lookups.flatMap(({ asked, answer, pictures }): SentMessage[] => [
    { role: "tutor", text: asked },
    { role: "learner", text: answer, ...(pictures && { pictures }) },
  ]);
}

/** About how many tokens a request with these messages takes. A model that reads no images isn't sent any. */
export function sizeOf(messages: SentMessage[], readsImages: boolean) {
  const images = !readsImages ? 0 : messages.reduce((sum, { photos = [], pictures = [] }) => sum + photos.length + pictures.length, 0);
  return tokensIn([SYSTEM, ...messages.map(({ text }) => text)], images);
}
