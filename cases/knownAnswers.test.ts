import { expect, test } from "vitest";
import { KNOWN_ANSWERS } from "../convex/knownAnswers";
import type { ModelMessage, ModelRequest } from "../convex/model";
import { requestFor } from "../convex/testRequest";
import { judged, play } from "../tests/fakeModel";
import { opensWith } from "./turns";
import { sayToTutor } from "./tutor";

const learners = (messages: ModelMessage[]) => messages.filter(({ role }) => role === "learner").map(({ text }) => text);

test.each(KNOWN_ANSWERS)("a model is tested on $id in the words of a real Thread", async (known) => {
  const requests: ModelRequest[] = [];
  const answer: typeof fetch = (_, init) => {
    requests.push(JSON.parse(init?.body as string) as ModelRequest);
    return Promise.resolve(play([judged("wrong"), "No."]));
  };
  await sayToTutor({ concept: known.concept, before: [opensWith(known)], says: known.says }, answer);
  const [inThread] = requests;
  const inTest = requestFor(known);
  expect(inTest.system).toBe(inThread!.system);
  expect(learners(inTest.messages)).toEqual(learners(inThread!.messages));
});
