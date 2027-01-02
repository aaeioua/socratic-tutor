// The scripted fake: stands in for server/claude.ts, at the same address and in
// the same form. It isn't in the app's image, so an install can't choose it.
import fs from "node:fs";
import http from "node:http";
import type { Access, ModelEvent, ModelRequest, OfferedModel, PlanUse, Problem } from "../convex/model.ts";
// The image has this, as the app has it.
import { KNOWN_ANSWERS } from "../convex/knownAnswers.ts";
// tests/browser/compose.yaml puts it beside this one.
import { freshState, ollama } from "./fakeOllama.ts";
import type { Answer as OllamaAnswer, OllamaRequest } from "./fakeOllama.ts";
import { LISTED, openRouter } from "./fakeOpenRouter.ts";
import type { Answer, OpenRouterRequest } from "./fakeOpenRouter.ts";

/**
 * Text to write, a wait in milliseconds, or starting the text over. Or how it
 * ends: by naming a model, with a problem, by breaking off, or, as the only
 * step, by not answering at all.
 */
export type Step =
  | string
  | number
  | { restart: true }
  | { model: string; nearLimit?: Problem }
  | (Problem & { onlyThis?: true })
  // The plan goes on with paid extra usage.
  | { extraUsage: { until?: number; onlyModel?: true } }
  | { breakOff: true }
  | { refuse: true };

export const FAKE_MODEL = "fake-1";

/** The models that can be chosen: those that the app starts with, and some that lack a level or can't read images. */
export const OFFERED: OfferedModel[] = [
  { model: "claude-opus-5-6", levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true },
  { model: "claude-sonnet-5-6", levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true },
  { model: "claude-haiku-5-5", levels: ["low", "medium", "high", "xhigh", "max"], readsImages: true },
  { model: "only-medium", levels: ["medium"], readsImages: true },
  { model: "no-levels", levels: [], readsImages: true },
  { model: "text-only", levels: ["low", "high"], readsImages: false },
];

/** How much of the plan's allowances is used. */
export const PLAN: PlanUse = { fiveHours: { used: 11, returnsAt: Date.UTC(2100, 0, 1, 17) }, week: { used: 76, returnsAt: Date.UTC(2100, 0, 4, 6) } };

/** Plays the steps. A script that doesn't say how it ends is a complete reply. */
export function play(script: Step[], signal?: AbortSignal | null): Response {
  if (script.some((step) => typeof step === "object" && "refuse" in step)) {
    return new Response(null, { status: 503 });
  }
  const lines = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let aborted = false;
      signal?.addEventListener("abort", () => {
        aborted = true;
        controller.error(signal.reason);
      });
      const send = (event: ModelEvent) =>
        controller.enqueue(lines.encode(`${JSON.stringify(event)}\n`));
      send({ type: "start", model: FAKE_MODEL });
      for (const step of script) {
        if (aborted) return;
        if (typeof step === "object" && "breakOff" in step) return controller.close();
        if (typeof step === "string") send({ type: "text", text: step });
        else if (typeof step === "number") await new Promise((go) => void setTimeout(go, step));
        else if ("restart" in step) send({ type: "restart" });
        else if ("extraUsage" in step) send({ type: "extra_usage", ...step.extraUsage });
        else if (!("refuse" in step)) {
          if ("model" in step) send({ type: "done", ...step });
          else {
            const { onlyThis, ...problem } = step;
            send({ type: "problem", problem, onlyThis });
          }
          return controller.close();
        }
      }
      if (aborted) return;
      send({ type: "done", model: FAKE_MODEL });
      controller.close();
    },
  });
  return new Response(body);
}

/**
 * A stand-in for `fetch` that answers each request with the script made for it,
 * and says how the app's sign-in stands, which models there are, and how much of the plan is used if it knows that.
 */
export function fakeFetch(
  scriptFor: (request: ModelRequest) => Step[],
  access: Access = null,
  offered = OFFERED,
  planUse: () => PlanUse | undefined = () => PLAN,
): typeof fetch {
  return async (url, init) => {
    if (isForUse(url)) {
      const use = planUse();
      return use ? Response.json(use) : new Response(null, { status: 503 });
    }
    if (init?.method !== "POST") return Response.json(isForModels(url) ? offered : access);
    return play(scriptFor(JSON.parse(init.body as string) as ModelRequest), init.signal);
  };
}

const isForModels = (url: unknown) => typeof url === "string" && url.endsWith("/models");
const isForUse = (url: unknown) => typeof url === "string" && url.endsWith("/usage");

/** Where the stand-in for OpenRouter is, for Convex's variable OPENROUTER_URL. It is at the same address as the fake. */
export const OPENROUTER_URL = "http://app:3002/openrouter";

/** Where the stand-in for Ollama is, for the Learner to enter. */
export const OLLAMA_ADDRESS = "app:11434";

/** In the app's container. A test writes an Access here, and without it all is well. */
export const ACCESS_FILE = "/tmp/access.json";

/** The same for which models there are. With "none" in it there is no Claude Code, and with "unknown" nobody can say. */
export const CLAUDE_MODELS_FILE = "/tmp/claude-models";

/** The same for a model that OpenRouter lists no more. */
export const DROPPED_FILE = "/tmp/dropped-by-openrouter";

const written = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : undefined);

/** Same as in server/claude.ts, which tests/browser/compose.yaml puts this file in place of. */
export function openModelAddress(port: number, secret: string) {
  const server = http.createServer((req, res) => {
    void (async () => {
      const path = /^\/openrouter(\/.*)$/.exec(req.url ?? "")?.[1];
      if (path) {
        const body = Buffer.concat(await req.toArray()).toString();
        const headers = { Authorization: req.headers.authorization ?? "" };
        const dropped = written(DROPPED_FILE);
        if (path === "/models" && dropped) return res.end(JSON.stringify({ data: LISTED.filter(({ id }) => id !== dropped) }));
        const answer = await openRouter(path, { headers, body }, scriptedAnswer);
        res.writeHead(answer.status, Object.fromEntries(answer.headers));
        for await (const piece of answer.body!) res.write(piece);
        return res.end();
      }
      if (req.headers.authorization !== `Bearer ${secret}`) return res.writeHead(401).end();
      if (req.method !== "POST") {
        if (isForModels(req.url)) {
          const which = written(CLAUDE_MODELS_FILE);
          return which === "unknown" ? res.writeHead(500).end() : res.end(JSON.stringify(which === "none" ? [] : OFFERED));
        }
        if (isForUse(req.url)) return res.end(JSON.stringify(PLAN));
        return res.end(written(ACCESS_FILE) ?? "null");
      }
      const request = JSON.parse(Buffer.concat(await req.toArray()).toString()) as ModelRequest;
      const reply = play(scriptIn(request) ?? usual(request));
      for await (const line of reply.body!) res.write(line);
      return res.end();
    })();
  });
  openOllama();
  return server.listen(port);
}

/** Ollama has an address of its own, as the real one does. */
function openOllama() {
  const state = freshState();
  const server = http.createServer((req, res) => {
    void (async () => {
      const body = Buffer.concat(await req.toArray()).toString();
      const answer = ollama(req.url ?? "", { body }, scriptedOnOllama, state);
      res.writeHead(answer.status, { "Content-Type": "application/json" });
      for await (const piece of answer.body!) res.write(piece);
      res.end();
    })();
  });
  server.listen(Number(OLLAMA_ADDRESS.split(":")[1]));
}

/**
 * The script that a browser test wrote into the Learner's message. If there are
 * several, the first is for the reply, and each lookup it asks for uses up one.
 */
function scriptIn({ job, messages }: ModelRequest): Step[] | undefined {
  if (job !== "tutoring") return undefined;
  const last = messages.findLastIndex(({ role, text }) => role === "learner" && text.includes("<learner>"));
  // Not from an earlier message that this one quotes.
  const [said = ""] = messages[last]!.text.split("<learner>").slice(-1);
  const scripts = [...said.matchAll(/```script\n(.*?)\n```/gs)];
  const lookups = messages.slice(last + 1).filter(({ role }) => role === "learner").length;
  const script = scripts[lookups]?.[1];
  return script === undefined ? undefined : (JSON.parse(script) as Step[]);
}

/** The same for a message that goes to Ollama. */
const scriptedOnOllama = ({ model, messages }: OllamaRequest) => scriptedAnswer({ model, messages }) as OllamaAnswer;

/** The same for a message that goes to OpenRouter, without the steps that are only about Claude, so that a message that Claude didn't answer can go on there. */
function scriptedAnswer({ messages }: Pick<OpenRouterRequest, "model" | "messages">): Answer {
  const turns = messages.slice(1).map(({ role, content }) => ({
    role: role === "user" ? ("learner" as const) : ("tutor" as const),
    text: typeof content === "string" ? content : content.map(({ text = "" }) => text).join("\n"),
  }));
  const isThread = turns.some(({ text }) => text.includes("<learner>"));
  const script = isThread ? scriptIn({ job: "tutoring", model: "", system: "", messages: turns }) : undefined;
  const goal = turns.findLast(({ text }) => text.includes("<learner_goal>"));
  if (goal) return forGoal(goal.text) as Answer;
  const known = testedOn(turns);
  if (known) return judgesWell(known.isRight);
  // Every request without a message of the Learner's is to read a page or for the Concept Map.
  if (!isThread) {
    const picture = messages.flatMap(({ content }) => (typeof content === "string" ? [] : content)).find(({ image_url }) => image_url)?.image_url?.url;
    return (picture ? transcribed(picture.replace(/^data:.*?,/, "")) : mapped(turns.at(-1)!.text)) as Answer;
  }
  const isOfClaude = (step: Step) => typeof step === "object" && ("extraUsage" in step || "message" in step);
  return (Array.isArray(script) ? script.filter((step) => !isOfClaude(step)) : (script ?? [judged("other"), "Go on."])) as Answer;
}

/** The known answer that a request has the model judge, if it is one of a test and not of a Thread. */
export function testedOn(messages: { text: string }[]) {
  const last = messages.at(-1)?.text ?? "";
  return KNOWN_ANSWERS.find(({ says, question }) => last.includes(`<learner>\n${says}\n</learner>`) && last.includes(question));
}

const judgesWell = (isRight: boolean) => (isRight ? [judged("right"), "Right."] : [judged("wrong"), "Not so."]);

/** Answers the requests of tests apart from all others, because choosing a model for tutoring sends one. */
export function tester<Request, Answer>(textsIn: (request: Request) => { text: string }[]) {
  const tested: Request[] = [];
  let judge: (isRight: boolean) => Answer | string[] = judgesWell;
  return {
    tested,
    /** How the model judges each known answer that it is tested with. */
    willJudge: (judges: (isRight: boolean) => Answer) => void (judge = judges),
    /** The answer to this request, if it is of a test. */
    answerIfTested: (request: Request) => {
      const known = testedOn(textsIn(request));
      if (!known) return undefined;
      tested.push(request);
      return judge(known.isRight);
    },
  };
}

/** What it answers when no script says otherwise. One model takes every answer for right, which a test of it finds out. */
function usual({ job, model, messages }: ModelRequest): Step[] {
  const { text, images } = messages.at(-1)!;
  if (job === "photos") return photosRead(images!.map(({ base64 }) => base64));
  if (job === "reading") return transcribed(images![0]!.base64);
  if (job === "careful_reading") return [2000, "A formula, $x^2 + y^2 = z^2$, which the stronger model has read."];
  if (job === "concept_map") return mapped(text);
  if (job === "tutoring" && model === "text-only") return [1000, judged("right"), "Right."];
  const known = job === "tutoring" && testedOn(messages);
  if (known) return judgesWell(known.isRight);
  return [judged("other"), ...(job === "tutoring" ? ["Go on."] : [])];
}

/** The hidden line that a reply begins with. */
export function judged(
  kind: string,
  { misjudged = false, misjudgedAnswer, pages = "enough", missing = "", chapter = "" }: {
    misjudged?: boolean;
    misjudgedAnswer?: string;
    pages?: string;
    // The idea that isn't on the map, and the title of the Chapter that covers it.
    missing?: string;
    chapter?: string;
  } = {},
) {
  const line = { check: "As expected.", misjudged, misjudged_answer: misjudgedAnswer, pages, missing, missing_chapter: chapter, kind };
  return `<judge>${JSON.stringify(line)}</judge>\n`;
}

/** What comes in place of a reply that needs more of the book, or another Concept. */
export function finds(lookup: { search: string[] } | { pages: (string | number)[] } | { concept: string }) {
  return `${judged("other", { pages: "look_up" })}<find>${JSON.stringify(lookup)}</find>`;
}

/** The hidden line that a reply ends with if it asks something. */
export function asks(part: number, question: string, expects = "The right answer.") {
  return `\n<asked part="${part}">${JSON.stringify({ question, expects })}</asked>`;
}

/** Reads any page in two seconds, but refuses one that is wider than it is high. The stronger model reads those too. */
function transcribed(picture: string): Step[] {
  const { width, height } = sizeOf(picture);
  return [2000, width > height ? "I can't transcribe this page." : "A formula, $x^2 + y^2 = z^2$, and some words around it."];
}

/**
 * Reads photos in a second: nothing in one that is wider than it is high, and the same two
 * lines, with a gap, in any other. A square one makes the request fail.
 */
function photosRead(photos: string[]): Step[] {
  const sizes = photos.map(jpegSize);
  if (sizes.some(({ width, height }) => width === height)) return [1000, { message: "Claude is busy or unavailable." }];
  const texts = sizes.map(({ width, height }, i) => {
    return `<photo n="${i + 1}">\n${width > height ? "" : "From $x^2 = 9$\nso $x = [?]$"}\n</photo>`;
  });
  return [1000, texts.join("\n")];
}

/** The size in dots that a JPEG gives in the first of its parts that has one. */
export function jpegSize(photo: string) {
  const bytes = Buffer.from(photo, "base64");
  let at = 2;
  while (![0xc0, 0xc1, 0xc2].includes(bytes[at + 1]!)) at += 2 + bytes.readUInt16BE(at + 2);
  return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
}

/** The size in dots that a PNG gives at its start. */
export function sizeOf(picture: string) {
  const bytes = Buffer.from(picture.slice(0, 32), "base64");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Answers any request for the Concept Map: for a goal, for the Chapters, a Chapter's Concepts, their Parts, its own version of one, or those that two have in common. */
function mapped(request: string): Step[] {
  if (request.includes("<learner_goal>")) return forGoal(request);
  if (request.includes("<learner_question>")) return fromThread(request);
  // Of two Concepts to be merged, the first Parts are the same.
  if (idsOf("b", request).length > 0) return [1000, JSON.stringify({ pairs: [{ second: "b1", first: "a1" }] })];
  if (request.includes('Return {"name":')) return ownVersion(request);
  if (request.includes('<page n="')) return onePerPage(request);
  const concepts = idsOf("c", request).map((id) => ({
    id,
    parts: ["what it says", "why it holds"],
  }));
  return concepts.length > 0 ? [1000, JSON.stringify({ concepts })] : sortedByTitle(request);
}

/**
 * Makes a Concept of each page, which needs the one before it. The first needs
 * the book's beginning. If the map has Concepts, the first page is about the
 * first of them. What later Chapters wait for is the first new Concept.
 */
function onePerPage(request: string): Step[] {
  const pages = [...request.matchAll(/<page n="(\d+)">\n(.*?)\n<\/page>/gs)];
  const [onMap] = idsOf("m", request);
  const all = pages.map(([, n, text], i) => ({
    id: i === 0 && onMap ? onMap : `c${i + 1}`,
    name: `Idea on page ${n}`,
    shows: `Can explain the idea on page ${n}.`,
    pages: [Number(n)],
    quote: text!.split(/\s+/).slice(0, 6).join(" "),
  }));
  const why = { why: "It is built on it.", quote: "words from the book", strength: "must" };
  const links = all.slice(1).map(({ id }, i) => ({ from: all[i]!.id, to: id, ...why }));
  const earlier = [{ name: "The first idea", section: "s1", needed_by: ["c1"], ...why }];
  const matched = all.filter(({ id }) => id === onMap);
  const concepts = all.filter(({ id }) => id !== onMap);
  const relied_on = idsOf("p", request).map((pid) => ({ pid, concept: concepts[0]?.id ?? null }));
  return [3000, JSON.stringify({ matched, concepts, links, earlier, relied_on })];
}

/** Makes a Concept of what was offered in two seconds, which needs the first on the map. An idea on "busy" fails every other time. */
function fromThread(request: string): Step[] {
  const [, idea = ""] = /Concept Map: "(.*)"\.\n/.exec(request) ?? [];
  if (idea.includes("busy") && (wasBusy = !wasBusy)) return [1000, { message: "Claude is busy or unavailable." }];
  const concept = { name: idea, shows: `Can explain ${idea}.`, parts: ["what it says", "why it holds"] };
  const links = idsOf("m", request).slice(0, 1).map((from) => ({ from, to: "c1", why: "It is built on it.", strength: "must" }));
  return [2000, JSON.stringify({ matched: null, concept, links })];
}

let wasBusy = false;

/**
 * Drafts three Concepts in three seconds, each needing the one before it, and matches the first on the map if there is
 * one. No map can be made of a goal that says "nothing". For one that says "busy", every other request fails.
 */
function forGoal(request: string): Step[] {
  const goal = /<learner_goal>\n(.*?)\n<\/learner_goal>/s.exec(request)![1]!;
  if (/nothing/i.test(goal)) return [1000, JSON.stringify({ no_map: "This names nothing that can be learned. Say which subject you mean." })];
  if (/busy/i.test(goal)) {
    wasBusy = !wasBusy;
    if (wasBusy) return [1000, { message: "Claude is busy or unavailable." }];
  }
  const [subject] = goal.split(/[.,\n]/);
  const concepts = ["First", "Second", "Third"].map((nth, i) => ({
    id: `c${i + 1}`,
    name: `${nth} idea of ${subject}`,
    shows: `Can explain the ${nth.toLowerCase()} idea of ${subject}.`,
    parts: ["what it says", "why it holds"],
  }));
  const matched = idsOf("m", request).slice(0, 1);
  const links = [...matched, "c1", "c2", "c3"].map((id, i, all) => ({ from: all[i - 1], to: id, why: "It is built on it.", strength: "must" }));
  return [3000, JSON.stringify({ name: `About ${subject}`, matched, concepts, links: links.slice(1) })];
}

/** Writes a Concept from the first of these pages. */
function ownVersion(request: string): Step[] {
  const n = /<page n="(\d+)">/.exec(request)![1];
  const concept = { name: `Another idea on page ${n}`, shows: `Can explain the other idea on page ${n}.`, parts: ["what it means", "where it is used"] };
  return [3000, JSON.stringify(concept)];
}

/** The names, such as m1, that a request gives to the entries of a list. */
function idsOf(letter: string, request: string) {
  return [...request.matchAll(new RegExp(`^(${letter}\\d+): `, "gm"))].map(([, id]) => id!);
}

/** Sorts the top level of an outline by its titles, after a wait in which the page can be seen. */
function sortedByTitle(request: string): Step[] {
  const entries = [...request.matchAll(/^(\d+): (\S.*) \(page \d+\)$/gm)].map(([, n, title]) => {
    const kinds = { Contents: "index", Index: "index", Answers: "answers", Preface: "other" };
    return { n: Number(n), kind: kinds[title as keyof typeof kinds] ?? "chapter" };
  });
  return [1000, JSON.stringify({ entries })];
}
