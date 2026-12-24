import type { Infer } from "convex/values";
import type { problem } from "./schema";

/**
 * The one way the app asks a model for anything. Nothing outside this file and
 * the address it calls knows which provider answers.
 */

export type ModelRequest = {
  // Which model does a job, and how, is decided behind the address.
  job: "tutoring";
  system: string;
  // The Thread so far, ending with the message to answer.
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
  constructor(readonly problem: Problem) {
    super(problem.message);
  }
}

const LONGEST_REPLY_MS = 5 * 60_000;

/**
 * Hands over all the text so far each time it changes, then returns the exact
 * model that wrote it. Throws a ModelError if the reply doesn't reach its end.
 */
export async function ask(
  request: ModelRequest,
  onText: (soFar: string) => void,
): Promise<{ model: string }> {
  let text = "";
  try {
    for await (const event of events(request)) {
      if (event.type === "text") onText((text += event.text));
      else if (event.type === "restart") onText((text = ""));
      else if (event.type === "done") return { model: event.model };
      else throw new ModelError(event.problem);
    }
  } catch (error) {
    if (error instanceof ModelError) throw error;
    console.error("The model's address failed:", error);
  }
  throw new ModelError({ message: "The reply broke off." });
}

async function* events(request: ModelRequest): AsyncGenerator<ModelEvent> {
  const response = await fetch(process.env.MODEL_URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.MODEL_SECRET}` },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(LONGEST_REPLY_MS),
  });
  if (!response.ok || !response.body) throw new Error(`It answered ${response.status}.`);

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
