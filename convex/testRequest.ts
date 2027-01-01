/**
 * What a model is sent to judge a known answer: a Thread that has just begun on a Concept of the sample, made with the
 * same words as a real one, but without a Project. Only the action that tests a model loads this, because it brings
 * the sample's pages.
 */
import sample from "../sample/judson.json";
import type { Id } from "./_generated/dataModel";
import { withSections } from "./bookContents";
import { sure } from "./checks";
import type { KnownAnswer } from "./knownAnswers";
import { standingFrom } from "./mastery";
import type { ModelMessage, ModelRequest } from "./model";
import { after, DEFAULT_STEPS } from "./policy";
import type { State } from "./policy";
import { judgeLine } from "./replyFormat";
import { contentsText, SYSTEM, turnText } from "./tutorPrompt";

const CHAPTERS = sample.chapters.filter(({ kind }) => kind === "chapter").map((chapter) => ({ ...chapter, kind: "chapter" as const }));

// The answers don't depend on what comes after the Concept.
const AHEAD = { missing: [] };

export function requestFor({ concept: name, part, question, expects, says }: KnownAnswer): Pick<ModelRequest, "system" | "messages"> {
  const concept = sure(CHAPTERS.flatMap(({ concepts = [] }) => concepts).find((one) => one.name === name));
  const state: State = { ...standingFrom(concept.parts, []), ...DEFAULT_STEPS, lead: "learner", askedBack: false, opening: true };
  const pages = concept.pages.map((n) => sure(sample.pages[n - 1]));
  const asked = { part: part - 1, question, expects };
  const { open } = after(state, { kind: "other", answer: "", message: NO_MESSAGE, reply: NO_MESSAGE, asked });
  const messages: ModelMessage[] = [
    { role: "learner", text: turnText({ contents: contents(), concept, state, ahead: AHEAD, pages, record: { mastered: [], asked: [] } }, "Let's begin.") },
    { role: "tutor", text: `${judgeLine({ kind: "other", misjudged: false })}\n${question}\n<asked part="${part}">${JSON.stringify({ question, expects })}</asked>` },
    { role: "learner", text: turnText({ concept, state: { ...state, opening: false, open }, ahead: AHEAD }, says) },
  ];
  return { system: SYSTEM, messages };
}

// The policy only keeps it for the log.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- There is no message, and nothing looks it up.
const NO_MESSAGE = "" as Id<"messages">;

function contents() {
  const numbered = sample.pages.map((page, i) => ({ n: i + 1, ...page }));
  const chapters = withSections(CHAPTERS, [], numbered).map(({ title, firstPage, sections }) => ({
    title,
    first: sure(sample.pages[firstPage - 1]).printed,
    sections,
  }));
  const concepts = CHAPTERS.flatMap(({ concepts = [] }) => concepts.map(({ name }) => name));
  return contentsText([{ name: sample.source, isText: false, chapters }], { concepts, removed: [], isBookless: false });
}
