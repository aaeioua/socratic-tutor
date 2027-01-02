/** What the app asks Ollama besides its models' answers, which are in ollamaModel.ts. */
import { ConvexError } from "convex/values";
import { fieldsOf, isRecord, sure } from "./checks";
import type { Doc } from "./_generated/dataModel";
import type { OfferedModel, Problem } from "./model";

// It answers these at once, also while a model is at work.
const LONGEST_LOOK_MS = 15_000;
// Before this one, it cut a prompt that was too long, and the app couldn't forbid it.
const OLDEST = [0, 12, 6];
/** As many characters of the fingerprint as Ollama itself shows. */
const SHOWN_DIGEST = 12;

// Either the Learner removed the address, or Compose doesn't start one beside the app any more.
export const NO_OLLAMA: Problem = {
  message: "The app has no Ollama any more. In Settings, under Models, you can see how to run one beside the app, or enter the address of another.",
  ofKey: true,
};

/** Where the Ollama is that Compose runs beside the app, if it does. server/start.ts sets it on every start. */
const besideTheApp = () => process.env.OLLAMA_BESIDE || undefined;
export const isBesideTheApp = () => besideTheApp() !== undefined;

/** Where to ask: at the address that the Learner entered, or else beside the app. */
export const ollamaAddressFor = (settings: Pick<Doc<"settings">, "ollama"> | null) => settings?.ollama?.address ?? besideTheApp();

/** Takes an address as the Learner types it, such as `host.docker.internal:11434`, and returns its host and port. Null if it is none. */
export function addressIn(typed: string) {
  const written = typed.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(written) ? written : `http://${written}`);
  } catch {
    return null;
  }
  const isPlain = url.username === "" && url.password === "" && url.pathname === "/" && url.search === "" && url.hash === "";
  if (!isPlain || url.hostname === "") return null;
  if (url.protocol === "https:") return url.origin;
  return url.protocol === "http:" ? url.host : null;
}

export const ollamaUrl = (address: string) => (address.startsWith("https://") ? address : `http://${address}`);

/** Why Ollama can't be asked, and what to do about it. */
export function notReached(address: string): Problem {
  if (address === besideTheApp()) {
    return { message: "The app can't reach the Ollama that runs beside it. It may still be starting, so try again in a moment. If that doesn't help, start the app again with Compose.", ofKey: true };
  }
  if (/^(https:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1?\])/.test(address)) {
    return { message: "The app runs in a container, where localhost is the app itself. For an Ollama on this computer, enter host.docker.internal:11434 in Settings, under Models.", ofKey: true };
  }
  return {
    message: `The app can't reach Ollama at ${address}. Start it, and have it listen beyond the computer itself, with OLLAMA_HOST set to 0.0.0.0. Ollama has no password, so whoever can reach that address can use it too.`,
    ofKey: true,
  };
}

/** A refusal that the Learner reads, either right away or on the message that got no reply. */
const refused = (problem: Problem) => new ConvexError({ code: "NOT_REACHED", ...problem });

/** Checks that an Ollama is there which the app can use. Refuses the address with the reason if not. */
export async function checkOllama(address: string) {
  const { version } = fieldsOf(await answerOf(address, "/api/version"));
  if (typeof version !== "string") throw refused(notOllama(address));
  if (isOlder(version)) throw refused({ message: `This is Ollama ${version}. The app needs 0.12.6 or later, because older ones cut long requests without saying so. Update Ollama.` });
}

/** One that is built from source calls itself 0.0.0, so it is let through. */
function isOlder(version: string) {
  const numbers = (/^(\d+)\.(\d+)\.(\d+)/.exec(version) ?? []).slice(1).map(Number);
  if (numbers.every((n) => n === 0)) return false;
  const at = numbers.findIndex((n, i) => n !== OLDEST[i]);
  return at >= 0 && sure(numbers[at]) < sure(OLDEST[at]);
}

const notOllama = (address: string): Problem => ({ message: `Something answers at ${address}, but it isn't Ollama.`, ofKey: true });

type Installed = { model: string; digest: string; context?: number; isRemote: boolean };

/** The models that are installed. Refuses with the reason if Ollama can't be reached. */
async function installedAt(address: string): Promise<Installed[]> {
  const { models } = fieldsOf(await answerOf(address, "/api/tags"));
  if (!Array.isArray(models)) throw refused(notOllama(address));
  return models.filter(isRecord).flatMap(({ name, digest, details, remote_host: host, remote_model: remote }) => {
    if (typeof name !== "string" || typeof digest !== "string") return [];
    return [{ model: name, digest, context: numberIn(recordIn(details).context_length), isRemote: Boolean(host) || Boolean(remote) }];
  });
}

/** The installed models that can do a job. One that only leads to a server of Ollama's is left out, because nothing is to leave the computer. */
export async function listedOnOllama(address: string): Promise<OfferedModel[]> {
  const here = (await installedAt(address)).filter(({ isRemote }) => !isRemote);
  const found = await Promise.all(here.map(async ({ model }) => asOffered(model, fieldsOf(await answerOf(address, "/api/show", { model })))));
  return found.flat();
}

/** What the app needs to know of a model, or nothing if it is none that answers. */
function asOffered(model: string, { capabilities, thinking, model_info: info }: Record<string, unknown>): OfferedModel[] {
  const can = (what: string) => Array.isArray(capabilities) && capabilities.includes(what);
  if (!can("completion")) return [];
  const about = recordIn(info);
  const { values } = recordIn(thinking);
  return [
    {
      provider: "ollama",
      model,
      levels: LEVELS.filter((level) => Array.isArray(values) && values.some((value) => AS_LEVEL.get(value) === level)),
      readsImages: can("vision"),
      context: numberIn(about[`${String(about["general.architecture"])}.context_length`]),
    },
  ];
}

const LEVELS = ["none", "low", "medium", "high", "max"] as const;
// Some models can only think or not.
const AS_LEVEL = new Map<unknown, (typeof LEVELS)[number]>([[false, "none"], [true, "high"], ["low", "low"], ["medium", "medium"], ["high", "high"], ["max", "max"]]);

/** The exact model that answers now, by the fingerprint of its file, and the most context that it takes. Or why it can't be asked. */
export async function readyOnOllama(address: string, model: string): Promise<{ judge: string; most?: number } | { problem: Problem }> {
  const installed = await installedAt(address).catch((error: unknown) => {
    if (error instanceof ConvexError) return { problem: notReached(address) };
    throw error;
  });
  if ("problem" in installed) return installed;
  const found = installed.find((one) => one.model === model);
  if (!found) return { problem: { message: `Ollama doesn't have ${model} any more. Install it again, or choose another model in Settings, under Models.`, onlyModel: true } };
  if (found.isRemote) return { problem: { message: `${model} doesn't run on your computer, but on a server of Ollama's, so nothing was sent. Choose another model in Settings, under Models.`, onlyModel: true } };
  return { judge: `${model}@${found.digest.replace("sha256:", "").slice(0, SHOWN_DIGEST)}`, most: found.context };
}

async function answerOf(address: string, path: string, body?: object): Promise<unknown> {
  let response;
  try {
    response = await fetch(`${ollamaUrl(address)}${path}`, { signal: AbortSignal.timeout(LONGEST_LOOK_MS), ...(body && { method: "POST", body: JSON.stringify(body) }) });
  } catch {
    throw refused(notReached(address));
  }
  // It may be a page of something else.
  return await response.json().catch(() => ({}));
}

const recordIn = (value: unknown) => (isRecord(value) ? value : {});
const numberIn = (value: unknown) => (typeof value === "number" && value > 0 ? value : undefined);
