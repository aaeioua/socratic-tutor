/**
 * Puts a message to the tutor through the app's own functions, on the sample
 * Project. What came before in the Thread is scripted, and only the reply to the
 * last message comes from a model.
 */
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { ModelError } from "../convex/model";
import { type Kind, KINDS } from "../convex/policy";
import schema from "../convex/schema";
import sample from "../sample/judson.json";
import { asks, judged, play, type Step } from "../tests/fakeModel";

/** A message of the Learner's, and what led up to it. */
export type Scene = {
  // By its name in the sample.
  concept: string;
  before: Exchange[];
  says: string;
};

/** What the Learner wrote and what the tutor made of it. */
export type Exchange = {
  says: string;
  kind: Kind;
  reply: string;
  // The question that the reply ends on, with the number of the Part it tests, from 1.
  asks?: { part: number; question: string; expects: string };
};

export type Reply = {
  // Missing if nobody could judge the message.
  kind?: Kind;
  model: string;
  // As the Learner sees it, and as the model wrote it.
  shown: string;
  sent: string;
  // What the policy asked for, by how the message could be judged.
  policy: Record<Kind, string>;
};

type Fetch = typeof fetch;

const LOOK_EVERY_MS = 20;

// Which case a request is for. Convex's functions run in the background, but in
// the context of the message that set them off.
const current = new AsyncLocalStorage<Fetch>();
const realFetch = globalThis.fetch;
globalThis.fetch = (...request) => (current.getStore() ?? realFetch)(...request);

/** Returns the reply to the scene's last message, or throws a ModelError if the model gives none. */
export async function sayToTutor({ concept, before, says }: Scene, answer: Fetch = realFetch): Promise<Reply> {
  const scripts = before.map(scriptOf);
  const scriptedFirst: Fetch = (url, init) => {
    const script = scripts.shift();
    return script ? Promise.resolve(play(script, init?.signal)) : answer(url, init);
  };
  return await current.run(scriptedFirst, async () => {
    const thread = await threadOn(concept);
    for (const { says } of before) await thread.say(says);
    const { message, reply } = await thread.say(says);
    return {
      kind: reply.judged?.kind,
      model: reply.model!,
      shown: reply.shown,
      sent: reply.sent,
      policy: policyIn(message.sent),
    };
  });
}

function scriptOf({ kind, reply, asks: asked }: Exchange): Step[] {
  return [judged(kind), reply, ...(asked ? [asks(asked.part, asked.question, asked.expects)] : [])];
}

/** A Thread on a Concept of a sample Project that nobody else uses. */
async function threadOn(name: string) {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  await t.mutation(internal.sample.load, { file, ...data });
  const thread = await t.run(async (ctx) => {
    const concept = (await ctx.db.query("concepts").collect()).find((one) => one.name === name);
    if (!concept) throw new Error(`The sample has no Concept named "${name}".`);
    const { chapter } = concept.quotes[0]!;
    const [thread] = await ctx.db.query("threads").filter((q) => q.eq(q.field("chapter"), chapter)).collect();
    // No function of the app changes it yet.
    await ctx.db.patch(thread!._id, { concept: concept._id });
    return thread!._id;
  });

  return {
    /** Sends a message and waits for the whole reply. */
    async say(text: string) {
      await learner.mutation(api.messages.send, { thread, text });
      for (;;) {
        await sleep(LOOK_EVERY_MS);
        const [last, before] = await t.run((ctx) =>
          ctx.db.query("messages").withIndex("by_thread", (q) => q.eq("thread", thread)).order("desc").take(2),
        );
        if (last!.problem) throw new ModelError(last!.problem);
        if (last!.status === "complete") return { message: before!, reply: last! as Doc<"messages"> };
      }
    },
  };
}

/** The table that went to the model with a message. */
function policyIn(sent: string) {
  const [, table = ""] = /<what_to_do>\n([^]*?)\n<\/what_to_do>/.exec(sent) ?? [];
  const rows = table.split("\n").map((row) => /^(\w+): (.*)$/.exec(row));
  const words = KINDS.map((kind) => {
    const row = rows.find((row) => row?.[1] === kind);
    if (!row) throw new Error(`The message to the tutor doesn't say what to do for "${kind}".`);
    return [kind, row[2]!];
  });
  return Object.fromEntries(words) as Record<Kind, string>;
}
