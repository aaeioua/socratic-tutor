import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, Query, SDKRateLimitInfo, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { fieldsOf } from "../convex/checks.ts";
import type { Access, ClaudeRequest, ModelEvent, ModelMessage, ModelRequest, OfferedModel, Problem } from "../convex/model.ts";
import { ENGINE } from "./engine.ts";
import { isAuthorized } from "./isAuthorized.ts";
import { planWatch } from "./planUsage.ts";

// Claude Code reads the folder it runs in, so it gets an empty one.
const EMPTY_FOLDER = "/tmp/empty";
fs.mkdirSync(EMPTY_FOLDER, { recursive: true });

// Where `claude-login` keeps the sign-in. Only Claude Code reads it. The checking
// cases run outside the container, on the sign-in in the developer's own folder.
const SIGN_IN = process.env.CLAUDE_HOME
  ? { HOME: process.env.CLAUDE_HOME }
  : { HOME: "/claude", CLAUDE_CONFIG_DIR: "/claude" };

// All that Claude Code is told about where it runs.
const ENVIRONMENT = {
  PATH: process.env.PATH,
  ...SIGN_IN,
  // Usage reports, error reports and updates.
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_TELEMETRY: "1",
  DISABLE_ERROR_REPORTING: "1",
  // What it would add to the prompt.
  CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO: "1",
  CLAUDE_CODE_DISABLE_CURRENT_DATE: "1",
  // The usual ten would leave the Learner waiting for minutes without a word.
  CLAUDE_CODE_MAX_RETRIES: "2",
};

/** Without tools, settings or anything that it would keep. */
const ALONE = {
  tools: [],
  settingSources: [],
  strictMcpConfig: true,
  persistSession: false,
  cwd: EMPTY_FOLDER,
  env: ENVIRONMENT,
} satisfies Options;

const SIGN_IN_COMMAND = `${ENGINE} compose exec app claude-login`;

const SIGNED_OUT: Problem = {
  message: "The app isn't signed in to Claude. In the app's folder, run:",
  command: SIGN_IN_COMMAND,
};

// A Backup from an install with it can be restored into one without.
const NOT_HERE: Problem = { message: "Claude Code isn't part of this install. Connect another provider in Settings, under Models.", ofKey: true };

// Using a sign-in doesn't extend it, so the Learner hears of its end this long before.
const WARN_BEFORE_MS = 3 * 24 * 60 * 60_000;

const THREAD_FORMAT = `The Thread so far comes in one message: each turn you were given is in <turn> tags, and each reply you gave is in <reply> tags. The photos of a turn, and the pictures of pages that it gives you, come right before it. Answer only the last <turn>, and don't put <reply> tags around it.`;

/**
 * The address that Convex calls to reach Claude Pro. compose.yaml doesn't open
 * its port, and it answers only to a caller who knows the secret.
 */
export function openModelAddress(port: number, secret: string) {
  const server = http.createServer((req, res) => {
    if (!isAuthorized(req, secret)) {
      res.writeHead(401).end();
      return;
    }
    respond(req, res).catch((error: unknown) => {
      console.error("[claude] failed:", error);
      res.destroy();
    });
  });
  return server.listen(port);
}

function respond(req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method === "POST") return answer(req, res);
  if (req.url === "/models") return listModels(res);
  return req.url === "/usage" ? tellUse(res) : checkSignIn(res);
}

async function answer(req: http.IncomingMessage, res: http.ServerResponse) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Comes from the same build of the app.
  const request = JSON.parse(Buffer.concat(await req.toArray()).toString()) as ClaudeRequest;
  // Stops Claude Code when Convex goes away.
  const gone = new AbortController();
  res.on("close", () => gone.abort());

  res.writeHead(200, { "Content-Type": "application/x-ndjson" });
  const send = (event: ModelEvent) => res.write(`${JSON.stringify(event)}\n`);
  try {
    const { job, extraAllowed, ...asked } = request;
    const held = IN_BACKGROUND.has(job) ? await plan.holds(request.model, extraAllowed) : undefined;
    if (held) {
      const { until, onlyModel } = held.problem;
      if (held.isExtra) send({ type: "extra_usage", until, onlyModel });
      send({ type: "problem", problem: held.problem, isHeld: true });
    } else send(await askClaude({ ...asked, isThread: job === "tutoring" }, gone, send));
  } catch (error) {
    if (gone.signal.aborted) return;
    console.error("[claude] failed:", error);
    send({ type: "problem", problem: { message: "Claude Code stopped unexpectedly." } });
  }
  res.end();
}

// The Learner waits for the others, and each of those is asked for by a press.
const IN_BACKGROUND = new Set<ModelRequest["job"]>(["concept_map", "reading", "careful_reading"]);

const LONGEST_LOOK_MS = 15_000;

/** What Claude Code says of the plan. */
const plan = planWatch(() =>
  withoutPrompt(new AbortController(), async (claude) => {
    const usage = claude.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
    // It would keep the work waiting for ever.
    const { promise: tooLate, reject } = Promise.withResolvers<never>();
    const timer = setTimeout(() => reject(new Error("It took too long.")), LONGEST_LOOK_MS);
    return await Promise.race([usage, tooLate]).finally(() => clearTimeout(timer));
  }),
);

async function tellUse(res: http.ServerResponse) {
  const use = await plan.use();
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(use));
}

async function checkSignIn(res: http.ServerResponse) {
  const send = (access: Access) => void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(access));
  if (!claudeCode()) return send({ problem: NOT_HERE });
  const { loggedIn, loginExpiresAt } = await signInStatus();
  // Without a date this is NaN, and no comparison with it holds.
  const endsAt = typeof loginExpiresAt === "string" ? Date.parse(loginExpiresAt) : Number.NaN;
  let access: Access = null;
  // After the end, Claude Code still says `loggedIn`.
  if (loggedIn !== true || endsAt <= Date.now()) access = { problem: SIGNED_OUT };
  else if (endsAt - Date.now() <= WARN_BEFORE_MS) access = { endsAt, command: SIGN_IN_COMMAND };
  send(access);
}

/** Where Claude Code is, unless this install was built without it. */
function claudeCode() {
  try {
    return import.meta.resolve(`@anthropic-ai/claude-agent-sdk-linux-${process.arch}/claude`);
  } catch {
    return undefined;
  }
}

/** Asks Claude Code, which answers from what it has saved, without using the network. */
async function signInStatus() {
  const claude = claudeCode();
  if (!claude) throw new Error("Claude Code isn't part of this install.");
  const env = { ...ENVIRONMENT, NODE_ENV: "production" as const };
  const options = { cwd: EMPTY_FOLDER, env, timeout: 10_000 };
  const answer = await new Promise<string>((resolve, reject) => {
    execFile(fileURLToPath(claude), ["auth", "status"], options, (error, stdout) => {
      // Signed out, it answers and exits with 1.
      if (stdout) resolve(stdout);
      else reject(error ?? new Error("Claude Code didn't say who is signed in."));
    });
  });
  return fieldsOf(JSON.parse(answer));
}

async function listModels(res: http.ServerResponse) {
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  const models = claudeCode() ? await modelsOf(gone) : [];
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(models));
}

/** The models that Claude Code reports, each once. It knows them without using the network or asking one. */
async function modelsOf(gone: AbortController): Promise<OfferedModel[]> {
  const reported = await withoutPrompt(gone, (claude) => claude.supportedModels());
  // Its "default" is one of the others. The exact name stays the same when an update has "sonnet" mean a newer one.
  const levels = new Map(reported.map(({ resolvedModel, value, supportedEffortLevels = [] }) => [resolvedModel ?? value, supportedEffortLevels]));
  // It doesn't say which read images, but every Claude model does.
  return [...levels].map(([model, levels]) => ({ model, levels, readsImages: true }));
}

/** Asks Claude Code itself for something, and no model. */
async function withoutPrompt<Answer>(abortController: AbortController, ask: (claude: Query) => Promise<Answer>): Promise<Answer> {
  // A prompt that never comes, and only ends.
  const { promise: end, resolve: stop } = Promise.withResolvers<IteratorReturnResult<undefined>>();
  const prompt: AsyncIterable<never> = { [Symbol.asyncIterator]: () => ({ next: () => end }) };
  const claude = query({ prompt, options: { ...ALONE, abortController } });
  try {
    const answer = await ask(claude);
    // Claude Code still writes to its folder until it has ended.
    stop({ done: true, value: undefined });
    while (!(await claude.next()).done);
    return answer;
  } finally {
    claude.close();
  }
}

type Asked = Omit<ModelRequest, "job"> & {
  // The messages are turns of one Thread.
  isThread: boolean;
};

/** Sends each piece of the answer as it comes, and returns how it ended. */
export async function askClaude(
  { system, messages, isThread, model: asked, effort }: Asked,
  abortController: AbortController,
  send: (event: ModelEvent) => void,
): Promise<ModelEvent> {
  const output = query({
    prompt: once(toClaude(messages, isThread)),
    options: {
      model: asked,
      // No Claude model reports these two here.
      effort: effort === "none" || effort === "minimal" ? undefined : effort,
      systemPrompt: isThread ? `${system}\n\n${THREAD_FORMAT}` : system,
      ...ALONE,
      verbatimPrompts: true,
      includePartialMessages: true,
      maxTurns: 1,
      abortController,
    },
  });

  let model: string | undefined;
  let streamed = "";
  // The finished message, which is what counts.
  const final = { id: "", text: "" };
  let allowance: Limit = {};
  let nearLimit: Problem | undefined;
  let failure: string | undefined;
  for await (const message of output) {
    if (message.type === "stream_event") {
      const { event } = message;
      if (event.type === "message_start") {
        model = event.message.model;
        // Claude Code lost the connection halfway and is trying again.
        if (streamed) send({ type: "restart" });
        streamed = "";
        send({ type: "start", model });
      }
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        streamed += event.delta.text;
        send({ type: "text", text: event.delta.text });
      }
    } else if (message.type === "rate_limit_event") {
      const { status, resetsAt, rateLimitType } = message.rate_limit_info;
      const onlyModel = rateLimitType && OF_ONE_MODEL.has(rateLimitType) ? (true as const) : undefined;
      const limit = { until: resetsAt && resetsAt * 1000, onlyModel };
      if (usesExtra(message.rate_limit_info)) {
        // The time that extra usage itself starts over isn't when the allowance returns.
        send({ type: "extra_usage", onlyModel, until: rateLimitType === "overage" ? undefined : limit.until });
      }
      if (status === "rejected") allowance = limit;
      if (status === "allowed_warning") nearLimit = { message: "Your Claude allowance is nearly used up.", ...limit };
    } else if (message.type === "system" && message.subtype === "model_refusal_no_fallback") {
      failure = "refusal";
    } else if (message.type === "assistant" && message.error) {
      failure ??= message.error;
    } else if (message.type === "assistant") {
      // It comes in one piece a block, all with the same ID.
      const { id, content } = message.message;
      if (id !== final.id) Object.assign(final, { id, text: "" });
      for (const block of content) if (block.type === "text") final.text += block.text;
      model = message.message.model;
    } else if (message.type === "result") {
      if (message.is_error || !model) {
        console.error("[claude] no reply:", "errors" in message ? message.errors : message.result);
        // Only now, because the time the allowance returns may come after the failure.
        const problem = failure
          ? problemFor(failure, allowance)
          : { message: "Claude couldn't answer." };
        const onlyThis = failure && ONLY_THIS.has(failure) ? (true as const) : undefined;
        return { type: "problem", problem, onlyThis };
      }
      // After some failures Claude Code asks again without streaming the answer.
      if (final.text !== streamed) {
        send({ type: "restart" });
        send({ type: "text", text: final.text });
      }
      return { type: "done", model, nearLimit };
    }
  }
  throw new Error("Claude Code ended without a result.");
}

/**
 * Whether the plan pays for a request with paid extra usage. This was never seen, and isn't documented, so any of the ways
 * that the SDK's types have for it counts.
 */
function usesExtra({ status, rateLimitType, overageStatus, isUsingOverage, overageInUse }: SDKRateLimitInfo) {
  if (overageStatus === "rejected") return false;
  if (isUsingOverage || overageInUse) return true;
  return status === "rejected" ? overageStatus !== undefined : rateLimitType === "overage";
}

// What fails because of the request, and would again.
const ONLY_THIS = new Set(["refusal", "invalid_request", "max_output_tokens"]);

/** When an allowance returns, and whether it is that of one model alone. */
type Limit = Pick<Problem, "until" | "onlyModel">;
// A plan can have these beside the allowance that all models share.
const OF_ONE_MODEL = new Set(["seven_day_opus", "seven_day_sonnet"]);

function problemFor(error: string, allowance: Limit): Problem {
  switch (error) {
    case "authentication_failed":
      return SIGNED_OUT;
    case "rate_limit":
      return { message: "Your Claude allowance is used up.", ...allowance };
    case "overloaded":
      return { message: "Claude is busy or unavailable.", onlyModel: true };
    case "model_not_found":
      return { message: "Claude doesn't have this model any more. Choose another one under Models.", onlyModel: true };
    case "server_error":
      return { message: "Claude is busy or unavailable." };
    case "refusal":
      return { message: "Claude declined to answer this." };
    default:
      return { message: `Claude couldn't answer (${error}).` };
  }
}

/** One block a message, so that Claude can reuse what it has already read. */
function toClaude(messages: ModelMessage[], isThread: boolean): SDKUserMessage {
  const content = messages.flatMap(({ role, text, images = [] }) => [
    ...images.flatMap(({ type, base64, label }) => [
      ...(label ? [{ type: "text" as const, text: label }] : []),
      { type: "image" as const, source: { type: "base64" as const, media_type: type, data: base64 } },
    ]),
    { type: "text" as const, text: isThread ? inTags(role, text) : text },
  ]);
  return { type: "user", message: { role: "user", content }, parent_tool_use_id: null };
}

function inTags(role: ModelMessage["role"], text: string) {
  const tag = role === "learner" ? "turn" : "reply";
  return `<${tag}>\n${text}\n</${tag}>`;
}

async function* once<Item>(item: Item) {
  yield item;
}
