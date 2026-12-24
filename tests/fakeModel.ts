// The scripted fake: stands in for server/claude.ts, at the same address and in
// the same form. It isn't in the app's image, so an install can't choose it.
import http from "node:http";
import type { ModelEvent, ModelRequest, Problem } from "../convex/model.ts";

/**
 * Text to write, a wait in milliseconds, or starting the text over. Or how it
 * ends: by naming a model, with a problem, by breaking off, or, as the only
 * step, by not answering at all.
 */
export type Step =
  | string
  | number
  | { restart: true }
  | { model: string }
  | Problem
  | { breakOff: true }
  | { refuse: true };

export const FAKE_MODEL = "fake-1";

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
      for (const step of script) {
        if (aborted) return;
        if (typeof step === "object" && "breakOff" in step) return controller.close();
        if (typeof step === "string") send({ type: "text", text: step });
        else if (typeof step === "number") await new Promise((go) => setTimeout(go, step));
        else if ("restart" in step) send({ type: "restart" });
        else if (!("refuse" in step)) {
          if ("model" in step) send({ type: "done", model: step.model });
          else send({ type: "problem", problem: step });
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
 * and says whether the app is signed in.
 */
export function fakeFetch(
  scriptFor: (request: ModelRequest) => Step[],
  signIn: Problem | null = null,
): typeof fetch {
  return async (_url, init) => {
    if (init?.method !== "POST") return Response.json(signIn);
    return play(scriptFor(JSON.parse(init.body as string) as ModelRequest), init.signal);
  };
}

/** Same as in server/claude.ts, which tests/browser/compose.yaml puts this file in place of. */
export function openModelAddress(port: number, secret: string) {
  const server = http.createServer((req, res) => {
    void (async () => {
      if (req.headers.authorization !== `Bearer ${secret}`) return res.writeHead(401).end();
      // Always signed in.
      if (req.method !== "POST") return res.end("null");
      const request = JSON.parse(Buffer.concat(await req.toArray()).toString()) as ModelRequest;
      const { text } = request.messages.at(-1)!;
      // The browser test writes the script it wants into the Learner's message.
      const [, script] = /```script\n(.*)\n```/s.exec(text) ?? [];
      const usual = request.job === "concept_map" ? sortedByTitle(text) : ["Go on."];
      const reply = play(script ? (JSON.parse(script) as Step[]) : usual);
      for await (const line of reply.body!) res.write(line);
      return res.end();
    })();
  });
  server.listen(port);
}

/** Sorts the top level of an outline by its titles, after a wait in which the page can be seen. */
function sortedByTitle(request: string): Step[] {
  const entries = [...request.matchAll(/^(\d+): (\S.*) \(page \d+\)$/gm)].map(([, n, title]) => {
    const kinds = { Contents: "index", Index: "index", Answers: "answers", Preface: "other" };
    return { n: Number(n), kind: kinds[title as keyof typeof kinds] ?? "chapter" };
  });
  return [1000, JSON.stringify({ entries })];
}
