// What the app reaches in a test about Ollama: the stand-in for it, and the address that runs Claude Code.
import { vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { ModelRequest } from "../convex/model";
import { learnerApp as learnerWithBook } from "./chapterBook";
import type { Reply } from "./chapterBook";
import { fakeFetch, judged, tester } from "./fakeModel";
import { freshState, ollama, SEER } from "./fakeOllama";
import type { Answer, OllamaRequest, State } from "./fakeOllama";
import { learnerInThread } from "./learnerInThread";

export const ADDRESS = "host.docker.internal:11434";
/** Where the one is that Compose starts beside the app. */
export const BESIDE = "ollama:11434";

/** Puts both in place of the network. Anything else that the app calls fails the test. */
export function standIns(answerTo: (request: OllamaRequest) => Answer) {
  const claude = fakeFetch(() => []);
  const state = freshState();
  // Has one model, so that a test can tell the two apart.
  const beside: State = { ...freshState(), models: [SEER] };
  const requests: OllamaRequest[] = [];
  const { tested, willJudge, answerIfTested } = tester<OllamaRequest, Answer>(({ messages }) => messages.map(({ content }) => ({ text: content })));
  const signals: (AbortSignal | null | undefined)[] = [];
  const fetched: typeof fetch = async (to, init) => {
    const url = to instanceof Request ? to.url : String(to);
    const [address, its] = url.startsWith(`http://${BESIDE}/`) ? [BESIDE, beside] : [ADDRESS, state];
    if (url.startsWith(`http://${address}/`)) {
      if (its.isDown) throw new TypeError("fetch failed");
      return ollama(url.slice(`http://${address}`.length), init, (request) => {
        const ofTest = answerIfTested(request);
        if (ofTest) return ofTest;
        requests.push(request);
        signals.push(init?.signal);
        return answerTo(request);
      }, its);
    }
    if (url.includes("localhost") || url.includes("nobody")) throw new TypeError("fetch failed");
    if (url.startsWith("http://elsewhere")) return new Response("<h1>A router</h1>");
    if (process.env.MODEL_URL && url.startsWith(process.env.MODEL_URL) && init?.method !== "POST") return await claude(to, init);
    throw new Error(`The app called ${url}.`);
  };
  vi.stubGlobal("fetch", vi.fn(fetched));
  return { state, beside, requests, tested, willJudge, signals };
}

type App = { learner: Awaited<ReturnType<typeof learnerInThread>>["learner"] };

/** What the Learner does under Models. */
export const settingsOf = ({ learner }: App) => ({
  save: (address = ADDRESS) => learner.action(api.ollamaAddress.save, { address }),
  setContext: (context: number) => learner.mutation(api.ollamaAddress.setContext, { context }),
  offered: () => learner.action(api.modelSettings.offeredOnOllama),
  choose: (job: "tutoring" | "concept_map" | "reading", model: string, project?: Id<"projects">) =>
    learner.action(api.modelSettings.chooseModel, { job, provider: "ollama", model, project }),
  readNoPages: () => learner.mutation(api.modelSettings.readNoPages, {}),
  inUse: () => learner.query(api.modelSettings.get),
});

/** A Learner in a Thread whose tutor is this model of Ollama's. */
export async function onOllama({ tutor = "seer:4b" }: { tutor?: string | null } = {}) {
  const app = await learnerInThread();
  const answers: Answer[] = [];
  const outside = standIns(() => answers.shift() ?? [judged("other"), "Go on."]);
  const settings = settingsOf(app);
  const all = {
    ...app,
    ...outside,
    ...settings,
    answers,
    /** Makes each of the Concept's pages this long. */
    lengthenPages: (letters: number) =>
      app.t.run(async (ctx) => {
        for (const { _id, text } of await ctx.db.query("pages").collect()) await ctx.db.patch(_id, { text: `${text} `.padEnd(letters, "and so on ") });
      }),
    /** Sends the last message again, which got no reply. */
    async sendAgain() {
      const { _id, shown } = (await app.read()).at(-1)!;
      await app.learner.mutation(api.messages.sendAgain, { message: _id, text: shown });
      await app.replyEnds();
    },
    async hears(text: string, ...replies: Answer[]) {
      answers.push(...replies);
      await app.send(text);
      await app.replyEnds();
      return (await app.read()).at(-1)!;
    },
  };
  if (tutor) {
    await settings.save();
    await settings.choose("tutoring", tutor);
  }
  return all;
}

/** A request to Ollama in the form that the scripted replies for Chapters are made for. */
export const asModelRequest = ({ model, messages }: OllamaRequest): ModelRequest => ({
  job: "concept_map",
  model,
  system: "",
  messages: messages.filter(({ role }) => role !== "system").map(({ content }) => ({ role: "learner", text: content })),
});

/** A Learner with the book of three Chapters, whose Concept Map is built by a model of Ollama's. Each request gets the next reply, and the last goes to all after it. */
export async function bookOnOllama(pdf?: Parameters<ReturnType<typeof learnerWithBook>["withBook"]>[0]) {
  const app = learnerWithBook();
  const added = await app.withBook(pdf);
  let left: Reply[] = [];
  let answer: ((request: OllamaRequest) => Answer | undefined) | undefined;
  const outside = standIns((request) => {
    const own = answer?.(request);
    if (own) return own;
    const reply = left.length > 1 ? left.shift()! : left[0]!;
    return (typeof reply === "function" ? reply(asModelRequest(request)) : reply) as Answer;
  });
  const settings = settingsOf(app);
  await settings.save();
  await settings.choose("concept_map", "seer:4b");
  return {
    ...app,
    ...added,
    ...outside,
    ...settings,
    answerWith: (...replies: Reply[]) => void (left = replies),
    /** Has some requests answered in another way. */
    answerIf: (other: typeof answer) => void (answer = other),
  };
}
