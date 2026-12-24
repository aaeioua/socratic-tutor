import type { Infer } from "convex/values";
import type { problem } from "./schema";

/**
 * The one way the app asks a model for anything. Nothing outside this file and
 * the address it calls knows which provider answers.
 */

export type ModelRequest = {
  // Which model does a job, and how, is decided behind the address.
  // "concept_map" covers all that builds the Concept Map, from finding the Chapters on.
  job: "tutoring" | "concept_map";
  system: string;
  // The Thread so far, ending with the message to answer. Other jobs have one message.
  messages: ModelMessage[];
};

export type ModelMessage = {
  role: "learner" | "tutor";
  text: string;
  images?: { type: "image/png" | "image/jpeg" | "image/webp"; base64: string }[];
};

export type Problem = Infer<typeof problem>;

/** What the address sends back, one JSON object a line. The last says how it ended. */
export type ModelEvent =
  | { type: "text"; text: string }
  // The text so far doesn't count. It is written again from the start.
  | { type: "restart" }
  | { type: "done"; model: string }
  | { type: "problem"; problem: Problem };

export class ModelError extends Error {
  constructor(
    readonly problem: Problem,
    // The model was busy with the reply all the time, so another try costs as much again.
    readonly tookTooLong = false,
  ) {
    super(problem.message);
  }
}

/** The app or the connection went away in the middle, so another try may work. */
export class BrokeOff extends Error {}

const LONGEST_REPLY_MS = 5 * 60_000;
const LONGEST_CHECK_MS = 15_000;

/**
 * Hands over all the text so far each time it changes, then returns the exact
 * model that wrote it. If the reply doesn't reach its end, throws a ModelError
 * when a model said why, and BrokeOff when nothing did.
 */
export async function ask(
  request: ModelRequest,
  onText: (soFar: string) => void,
  signal: AbortSignal,
): Promise<{ model: string }> {
  const giveUp = new AbortController();
  signal.addEventListener("abort", () => giveUp.abort());
  let tookTooLong = false;
  const timer = setTimeout(() => {
    tookTooLong = true;
    giveUp.abort();
  }, LONGEST_REPLY_MS);

  let text = "";
  try {
    for await (const event of events(request, giveUp.signal)) {
      if (event.type === "text") onText((text += event.text));
      else if (event.type === "restart") onText((text = ""));
      else if (event.type === "done") return { model: event.model };
      else throw new ModelError(event.problem);
    }
  } catch (error) {
    if (error instanceof ModelError) throw error;
    if (tookTooLong) throw new ModelError({ message: "The reply took too long." }, true);
    if (!signal.aborted) console.error("The model's address failed:", error);
  } finally {
    clearTimeout(timer);
  }
  throw new BrokeOff();
}

/** No whole reply, why, and whether the try counts as one that came to nothing. */
export type NoReply = { problem: Problem; broken: boolean };

/** Asks for a reply that is only of use when it is whole. */
export async function askForConceptMap(
  request: { system: string; text: string },
): Promise<{ reply: string } | NoReply> {
  const { system, text } = request;
  let reply = "";
  try {
    await ask(
      { job: "concept_map", system, messages: [{ role: "learner", text }] },
      (soFar) => {
        reply = soFar;
      },
      new AbortController().signal,
    );
    return { reply };
  } catch (error) {
    if (error instanceof ModelError) return { problem: error.problem, broken: error.tookTooLong };
    if (error instanceof BrokeOff) {
      return { problem: { message: "The connection to the model broke off." }, broken: false };
    }
    throw error;
  }
}

/** Why no model can answer until the Learner does something, or null if none is known. */
export async function accessProblem(): Promise<Problem | null> {
  try {
    const response = await call({ signal: AbortSignal.timeout(LONGEST_CHECK_MS) });
    return (await response.json()) as Problem | null;
  } catch (error) {
    console.error("The model's address failed:", error);
    return null;
  }
}

async function call(init: RequestInit) {
  const response = await fetch(process.env.MODEL_URL!, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.MODEL_SECRET}` },
  });
  if (!response.ok || !response.body) throw new Error(`It answered ${response.status}.`);
  return response as Response & { body: ReadableStream<Uint8Array> };
}

async function* events(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
  const response = await call({ method: "POST", body: JSON.stringify(request), signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const line of lines) yield JSON.parse(line) as ModelEvent;
  }
}
