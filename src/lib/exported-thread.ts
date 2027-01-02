/** A Thread as Markdown, for an Export. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { MARK, SHOWN_CITATION } from "../../convex/citations";
import { withDollarSigns } from "../../convex/dollarSigns";
import { hasPages } from "../../convex/kinds";
import { dateOf } from "@/lib/record-words";

type Message = FunctionReturnType<typeof api.messages.list>["page"][number];
type Thread = FunctionReturnType<typeof api.exports.threads>["page"][number];
type Source = FunctionReturnType<typeof api.exports.map>["sources"][number];

const ENDED: Partial<Record<Message["status"], string>> = {
  waiting: "This got no reply.",
  writing: "The tutor was still writing this.",
  stopped: "Stopped before it was finished.",
  cut_off: "Cut off before it was finished.",
};

/** The Thread with its messages, oldest first. `photos` has the address of each message's photos, as seen from the file. */
export function threadText({ title, startedAt, isReview }: Thread, messages: Message[], sources: Source[], photos: Map<Message, string[]>) {
  const opening = [`# ${plain(title)}`, `${isReview ? "A review, started" : "Started"} on ${dateOf(startedAt)}.`];
  const said = messages.flatMap((message) => messageBlocks(message, sources, photos.get(message) ?? []));
  return `${[...opening, ...said].join("\n\n")}\n`;
}

function messageBlocks(message: Message, sources: Source[], photos: string[]) {
  const { role, shown, status, beginsReview } = message;
  // The app sent this one, and it shows only while it has no reply.
  if (beginsReview) return ["*The review hasn't begun.*"];
  const ended = ENDED[status];
  return [
    `## ${role === "learner" ? "You" : "Tutor"}`,
    ...photos.map((address, i) => `![Photo ${i + 1}](${address})`),
    ...(shown.trim() === "" ? [] : [quoted(shown)]),
    ...(ended ? [`*${ended}*`] : []),
    ...citationBlocks(message, sources),
  ];
}

/**
 * What was written, as a quote. So a heading in it isn't taken for one of the file's own, and code or a formula that a
 * reply was cut off in ends with it.
 */
function quoted(text: string) {
  const lines = withDollarSigns(text.replaceAll(MARK, "")).trim().split("\n");
  return lines.map((line) => `> ${line}`.trimEnd()).join("\n");
}

function citationBlocks({ shown, citations = [] }: Message, sources: Source[]) {
  if (citations.length === 0) return [];
  const places = shown.match(SHOWN_CITATION) ?? [];
  const lines = citations.map(({ source: id, page, words, found }, i) => {
    const source = sources.find(({ _id }) => _id === id);
    // If they don't match one to one, a place could be another one's.
    const shownPlace = places.length === citations.length ? places[i]?.slice(1, -1).replaceAll(MARK, "") : undefined;
    const place = shownPlace ?? (source && hasPages(source.kind) ? `page ${page} of the file` : undefined);
    const where = [source ? source.name : "A source that you have removed", place].filter((one) => one !== undefined);
    const quote = onOneLine(words);
    return `- ${plain(where.join(", "))}${quote && `: “${quote}”${found ? "" : " (these words weren't found there)"}`}`;
  });
  return ["Cited here:", lines.join("\n")];
}

const onOneLine = (text: string) => text.replaceAll(/\s+/g, " ").trim();

/** A name in Markdown, where none of its signs mean anything. */
const plain = (name: string) => onOneLine(name).replaceAll(/[\\`*_[\]<>#$~|]/g, String.raw`\$&`);
