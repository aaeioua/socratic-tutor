/** Makes an Export of a Project: one zip that the Learner can read without the app. */
import type { ConvexReactClient } from "convex/react";
import type { FunctionReturnType, PaginationOptions, PaginationResult } from "convex/server";
import { ConvexError } from "convex/values";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { isRecord } from "../../convex/checks";
import { isPutBack } from "../../convex/merges";
import { openingOf, recordPage, sectionOf } from "@/components/exported-record";
import { threadText } from "@/lib/exported-thread";
import { dateOf } from "@/lib/record-words";

type Client = Pick<ConvexReactClient, "query">;
type Message = FunctionReturnType<typeof api.messages.list>["page"][number];
type Concepts = FunctionReturnType<typeof api.exports.map>["concepts"];

// A query can read 16 MiB at most. A message has all that the model was sent with it, and for some, others are read too.
const MESSAGES = { numItems: 50, maximumBytesRead: 2 * 1024 * 1024 };
const ENTRIES = { numItems: 1000, maximumBytesRead: 8 * 1024 * 1024 };
const THREADS = { numItems: 200, maximumBytesRead: 8 * 1024 * 1024 };
// In letters. In UTF-8 each can take four bytes, and a system takes 255 for a name.
const MAX_NAME = 50;

/** `photoAt` gets a photo from the address that Convex gives it, and `onProgress` hears which share is done, from 0 to 1. */
export async function exportProject(
  client: Client,
  { _id: project, name }: { _id: Id<"projects">; name: string },
  photoAt: (address: string) => Promise<Uint8Array>,
  onProgress: (share: number) => void = () => undefined,
) {
  const madeAt = Date.now();
  const zip = newZip();
  const threads = await threadsOf(client, project);
  const { concepts: listed } = await client.query(api.exports.map, { project });
  const steps = threads.length + listed.filter(isOwn).length;
  let done = 0;
  // More may come in meanwhile.
  const step = () => onProgress(Math.min(1, ++done / steps));

  const read = [];
  for (const [i, thread] of threads.entries()) {
    const number = String(i + 1).padStart(3, "0");
    const messages = await messagesOf(client, thread._id);
    step();
    if (!messages) continue;
    const photos = new Map<Message, string[]>();
    let count = 0;
    for (const message of messages) {
      const addresses = [];
      for (const address of message.photos ?? []) {
        const file = `photos/${number}-${++count}.jpg`;
        zip.add(`threads/${file}`, await photoAt(address));
        addresses.push(file);
      }
      photos.set(message, addresses);
    }
    read.push({ file: `threads/${number} ${fileName(thread.title, "Thread")}.md`, thread, messages, photos });
  }
  const entries = await all((paginationOpts) => client.query(api.exports.log, { project, paginationOpts }), ENTRIES);

  // After those, because the app can go on meanwhile, and what they name has to be in the map.
  const { map, records } = await recordsOf(client, project, step);
  for (const { file, thread, messages, photos } of read) zip.add(file, threadText(thread, messages, map.sources, photos));
  const opening = openingOf({ project: name, goal: map.goal, madeAt, concepts: records.map(({ concept }) => concept) });
  zip.add("learner-model.html", recordPage(opening, records.map(({ section }) => section)));
  const about = { project: { _id: project, name }, madeAt: new Date(madeAt).toISOString() };
  zip.add("concept-map.json", inJson({ ...about, ...map }));
  zip.add("log.json", inJson({ ...about, entries }));
  zip.add("read-me.txt", readMe(name, madeAt));
  return { name: `${fileName(name, "Project")} export ${dayOf(madeAt)}.zip`, zip: zip.finish() };
}

/** The Concept Map, and the record of each Concept that isn't part of another one, with its section of the page. */
async function recordsOf(client: Client, project: Id<"projects">, step: () => void) {
  let map = await client.query(api.exports.map, { project });
  for (;;) {
    const records = [];
    for (const { _id, name, can, deleted } of map.concepts.filter(isOwn)) {
      const record = await client.query(api.learnerModel.get, { concept: _id });
      const concept = { _id, name, can, deleted, merged: namesMergedInto(map.concepts, _id), record };
      records.push({ concept, section: sectionOf(concept) });
      step();
    }
    // A record is that of what the Concept is part of by then. So if the Learner has merged or split some since, all are read again.
    const now = await client.query(api.exports.map, { project });
    if (shapeOf(now.concepts) === shapeOf(map.concepts)) return { map, records };
    map = now;
  }
}

/** Which Concepts there are, what is part of what, and which Parts each has. */
function shapeOf(concepts: Concepts) {
  return JSON.stringify(concepts.map(({ _id, merged, parts }) => [_id, merged?.into, parts.map(({ id }) => id)]));
}

/** A Thread's messages, oldest first, or undefined if the Learner has deleted it since. */
async function messagesOf(client: Client, thread: Id<"threads">) {
  try {
    const newestFirst = await all((paginationOpts) => client.query(api.messages.list, { thread, paginationOpts }), MESSAGES);
    return newestFirst.toReversed();
  } catch (error) {
    if (error instanceof ConvexError && isRecord(error.data) && error.data.code === "NO_THREAD") return undefined;
    throw error;
  }
}

/** Every Thread once, the one started first before the others. */
async function threadsOf(client: Client, project: Id<"projects">) {
  const found = await all((paginationOpts) => client.query(api.exports.threads, { project, paginationOpts }), THREADS);
  return [...new Map(found.map((one) => [one._id, one])).values()].toSorted((a, b) => a.startedAt - b.startedAt);
}

async function all<One>(ask: (paginationOpts: PaginationOptions) => Promise<PaginationResult<One>>, atOnce: Omit<PaginationOptions, "cursor">) {
  const found: One[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { page, isDone, continueCursor }: PaginationResult<One> = await ask({ ...atOnce, cursor });
    found.push(...page);
    if (isDone) return found;
    cursor = continueCursor;
  }
}

/** Those that were merged are part of another one. */
const isOwn = ({ merged }: Concepts[number]) => !merged;

/** What those were called that the Learner merged into a Concept, also by way of others. */
function namesMergedInto(concepts: Concepts, id: Id<"concepts">): string[] {
  return concepts
    .filter(({ merged }) => merged?.into === id)
    .flatMap((one) => [...(isPutBack(one, id) ? [] : [one.name]), ...namesMergedInto(concepts, one._id)]);
}

/** A name that a file can have on Linux, Mac and Windows, if something else stands before or after it. */
function fileName(name: string, otherwise: string) {
  const allowed = name.normalize("NFC").replaceAll(/[<>:"/\\|?*\p{C}]/gu, " ").replaceAll(/\s+/g, " ").replace(/^[. ]+/, "");
  return Array.from(allowed).slice(0, MAX_NAME).join("").replace(/[. ]+$/, "") || otherwise;
}

/** The day on the Learner's calendar, such as 2027-01-31. */
function dayOf(time: number) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

const inJson = (content: object) => JSON.stringify(content, null, 2);

function readMe(name: string, madeAt: number) {
  const time = new Date(madeAt).toLocaleTimeString("en-GB", { timeStyle: "short" });
  return `${name}

This is an export of one project from Socratic Tutor, made on ${dateOf(madeAt)} at ${time}.
It is for reading outside the app, and can't be loaded back into the app. A backup can.

threads
    Your threads, numbered in the order you started them. Each is a Markdown text,
    which any text editor opens. Formulas are in LaTeX, between dollar signs.
    The photos you sent are in the folder "photos" in there.

learner-model.html
    Where you stood on each concept, with its parts, your answers and what you said
    yourself. It opens in a browser, also without a connection.

concept-map.json
    The concepts, and as "links" what each on your map needs, for use by other
    programs. It also has the concepts that you deleted or merged into another.

log.json
    Everything that was recorded about your learning, oldest first, for use by other
    programs. Its "concept" is the "_id" of one in concept-map.json, and its "part"
    the "id" of one of the parts there. The words of a part or link that you removed
    are in the entry of that edit. Times are in milliseconds since 1 January 1970.

Your books and other sources aren't in here. You can download each in the app, on its own page.
`;
}

/** A zip that is put together in memory, a file at a time. */
function newZip() {
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  const zip = new Zip((error, piece) => {
    if (error) throw error;
    pieces.push(piece);
  });
  return {
    add(name: string, content: string | Uint8Array) {
      // A photo doesn't get any smaller.
      const file = typeof content === "string" ? new ZipDeflate(name) : new ZipPassThrough(name);
      zip.add(file);
      file.push(typeof content === "string" ? new TextEncoder().encode(content) : content, true);
    },
    finish() {
      zip.end();
      return new Blob(pieces, { type: "application/zip" });
    },
  };
}
