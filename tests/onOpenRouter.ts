// What the app reaches in a test about OpenRouter: the stand-in for it, the address that keeps its key, and the one that runs Claude Code.
import { vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { Access, ModelRequest, OfferedModel, PlanUse } from "../convex/model";
import { definition, finds, ideal, learnerApp as learnerWithBook, outline, twoParts } from "./chapterBook";
import { fakeFetch, judged, tester } from "./fakeModel";
import type { Step } from "./fakeModel";
import { GOOD_KEY, openRouter } from "./fakeOpenRouter";
import type { Answer, OpenRouterRequest, State } from "./fakeOpenRouter";
import { learnerInThread } from "./learnerInThread";
import { makePdf, numberedWords, prose } from "./pdf";

const OPENROUTER = "https://openrouter.ai/api/v1";

type Claude = { access?: Access; offered?: OfferedModel[]; answer?: (request: ModelRequest) => Step[]; planUse?: () => PlanUse | undefined };

/** Puts all of them in place of the network. Anything else that the app calls fails the test. */
export function standIns(answerTo: (request: OpenRouterRequest) => Answer, { access = null, offered, answer = () => [], planUse }: Claude = {}) {
  // Whatever the computer that runs the tests has set.
  vi.stubEnv("OPENROUTER_API_KEY", undefined);
  vi.stubEnv("OPENROUTER_URL", undefined);
  const claude = fakeFetch(answer, access, offered, planUse);
  const called: string[] = [];
  const requests: OpenRouterRequest[] = [];
  // Those too that it refused by itself, or that only asked about training.
  const sent: OpenRouterRequest[] = [];
  const { tested, willJudge, answerIfTested } = tester<OpenRouterRequest, Answer>(textsIn);
  const signals: (AbortSignal | null | undefined)[] = [];
  const state: State & { isDown: boolean } = { isDown: false };
  const fetched: typeof fetch = async (to, init) => {
    const url = to instanceof Request ? to.url : String(to);
    called.push(url);
    if (url.startsWith(`${OPENROUTER}/`)) {
      if (state.isDown) throw new TypeError("fetch failed");
      const asked = url.endsWith("/chat/completions") ? (JSON.parse(init?.body as string) as OpenRouterRequest) : undefined;
      const ofTest = asked && answerIfTested(asked);
      if (ofTest) {
        called.pop();
        return await openRouter(url.slice(OPENROUTER.length), init, () => ofTest, state);
      }
      if (asked) sent.push(asked);
      return await openRouter(url.slice(OPENROUTER.length), init, (request) => {
        requests.push(request);
        signals.push(init?.signal);
        return answerTo(request);
      }, state);
    }
    if (url === process.env.KEY_URL) {
      vi.stubEnv("OPENROUTER_API_KEY", init?.method === "DELETE" ? undefined : (init?.body as string));
      return new Response(null, { status: 204 });
    }
    if (process.env.MODEL_URL && url.startsWith(process.env.MODEL_URL)) return await claude(to, init);
    throw new Error(`The app called ${url}.`);
  };
  vi.stubGlobal("fetch", vi.fn(fetched));
  return { called, requests, sent, tested, willJudge, signals, state };
}

/** A Learner in a Thread, with stand-ins for OpenRouter and for Claude Code. Without `key`, none has been entered. */
export async function onOpenRouter({ key = GOOD_KEY, claude }: { key?: string | null; claude?: Parameters<typeof standIns>[1] } = {}) {
  const app = await learnerInThread();
  const answers: Answer[] = [];
  const outside = standIns(() => answers.shift() ?? [judged("other"), "Go on."], claude);
  const all = {
    ...app,
    ...outside,
    answers,
    save: (key: string) => app.learner.action(api.openRouterKey.save, { key }),
    remove: () => app.learner.action(api.openRouterKey.remove, {}),
    key: () => app.learner.query(api.openRouterKey.get),
    pick: (provider: "claude" | "openrouter", project?: typeof app.project) => app.learner.action(api.modelSettings.chooseProvider, { provider, project }),
    choose: (job: "tutoring" | "concept_map" | "reading", model: string) =>
      app.learner.action(api.modelSettings.chooseModel, { job, provider: "openrouter", model }),
    settings: () => app.learner.query(api.modelSettings.get),
    notice: () => app.learner.query(api.access.tutoring, {}),
    async hears(text: string, ...replies: Answer[]) {
      answers.push(...replies);
      await app.send(text);
      await app.replyEnds();
      return (await app.read()).at(-1)!;
    },
  };
  if (key) {
    await all.save(key);
    await all.pick("openrouter");
  }
  return all;
}

const textsIn = (request: OpenRouterRequest) => request.messages.map(({ content }) => ({ text: typeof content === "string" ? content : content.map(({ text = "" }) => text).join("\n") }));
const partsOf = (request: OpenRouterRequest) => request.messages.flatMap(({ content }) => (typeof content === "string" ? [{ type: "text", text: content }] : content));
export const imagesIn = (request: OpenRouterRequest) => partsOf(request).flatMap(({ image_url }) => (image_url ? [image_url.url] : []));

const PAGE_READ = "A formula, $x^2 + y^2 = z^2$, and some words around it.";

/** Two Projects with a book that has a formula on each page, so that they all have to be read. */
export async function withBooks() {
  const app = learnerWithBook();
  const pages = Array.from({ length: 12 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }]);
  const [first, second] = [await app.withBook(makePdf(pages, { outline })), await app.withBook(makePdf(pages, { outline }))];
  const found = finds([definition, ideal]);
  const textFor = (text: string, images: number) => {
    if (images > 0) return [PAGE_READ];
    if (!text.includes('<page n="')) return twoParts as string[];
    return (found as (request: ModelRequest) => string[])({ messages: [{ role: "learner", text }] } as ModelRequest);
  };
  const refused = { isOn: false, fromSecondPage: false, firstPage: false };
  let filtered: string | undefined;
  let pagesAsked = 0;
  const answer = ({ messages }: ModelRequest) => textFor(messages[0]!.text, messages[0]!.images?.length ?? 0);
  const outside = standIns((request): Answer => {
    if (refused.isOn) return { status: 402, error: { message: "Insufficient credits." } };
    const images = imagesIn(request).length;
    if (refused.firstPage && images > 0) {
      filtered ??= imagesIn(request)[0];
      if (filtered === imagesIn(request)[0]) return { status: 403, error: { message: "Input flagged", metadata: { reasons: ["violence"] } } };
    }
    if (refused.fromSecondPage && images > 0) {
      pagesAsked += 1;
      // The first is still being read when the key's credit runs out.
      return pagesAsked === 1 ? [5000, PAGE_READ] : { status: 402, error: { message: "Insufficient credits." } };
    }
    return textFor(partsOf(request).map(({ text }) => text ?? "").join("\n"), images);
  }, { answer });
  await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
  const onOpenRouter = { provider: "openrouter" as const, project: first.project };
  await app.learner.action(api.modelSettings.chooseProvider, onOpenRouter);
  const reading = (source: Id<"sources">) => () => app.learner.query(api.pages.reading, { source });
  /** Until nothing is left to do for a Source. Its progress has nothing to show either before the pages to read are chosen. */
  const isWorkedOff = (source: Id<"sources">) =>
    app.until(
      () => app.t.run((ctx) => ctx.db.query("jobs").withIndex("by_source", (q) => q.eq("source", source)).collect()),
      (jobs) => jobs.every(({ status }) => status === "done" || status === "failed"),
    );
  return { app, first, second, ...outside, refused, reading, isWorkedOff };
}
