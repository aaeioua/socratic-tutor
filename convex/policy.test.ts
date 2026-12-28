import { describe, expect, test } from "vitest";
import { withResult } from "./mastery";
import type { Id } from "./_generated/dataModel";
import { after as leftAfter, DEFAULT_STEPS, KINDS, moveFor, nextPart } from "./policy";
import type { Asked, Kind, Lead, OpenQuestion, PartState, State } from "./policy";

const leads: Lead[] = ["learner", "tutor"];
const failed: Kind[] = ["wrong", "partial", "right_bad_reason", "dont_know"];

/** A Concept with Parts a, b and so on, and an estimate that one pass won't bring to 0.95. */
function concept(lead: Lead, ...states: PartState[]): State {
  const parts = states.map((state, i) => ({ id: "abcd"[i]!, state }));
  const asked = parts.flatMap(({ id, state }) => (state === "untouched" ? [] : [id]));
  return { ...DEFAULT_STEPS, lead, status: "learning", estimate: 0.2, parts, asked, onWord: [], askedBack: false, opening: false };
}

const message = "message" as Id<"messages">;
const reply = "reply" as Id<"messages">;
type Turn = Parameters<typeof leftAfter>[1];
/** What a message and the reply to it leave behind, whatever their IDs are. */
const after = (state: State, turn: Omit<Turn, "message" | "reply">) => leftAfter(state, { message, reply, ...turn });

const first: OpenQuestion = {
  id: "first",
  part: "a",
  root: "Is N normal?",
  question: "Is N normal?",
  expects: "Yes, because its index is 2.",
  tries: 0,
  helped: false,
  askedWhy: false,
  justTaught: false,
  missed: false,
};
const withOpen = (state: State, open: Partial<OpenQuestion> = {}): State => ({
  ...state,
  open: { ...first, ...open },
});
const smaller: Asked = { part: 0, question: "How many cosets has N?", expects: "Two." };
const another: Asked = { part: 0, question: "Is the kernel normal?", expects: "Yes, always." };

test("a gap is only asked about in a Review while a question is open", () => {
  const on: State = { ...concept("tutor", "passed"), review: { part: 0 } };
  expect(moveFor(withOpen(on), "unreadable")).toEqual({ does: "ask_gap" });
  expect(moveFor(on, "unreadable")).toEqual({ does: "go_on", next: { to: "ask_in_review", part: 0 } });
  expect(moveFor({ ...on, review: {} }, "unreadable")).toEqual({ does: "stay_done" });
});

describe.each(leads)("with the %s leading", (lead) => {
  const next = (part: number) => ({ to: lead === "tutor" ? "ask" : "offer", part });
  const asked = withOpen(concept(lead, "untouched", "untouched"));

  test("a right answer without help is confirmed, and the tutor goes on", () => {
    expect(moveFor(asked, "right")).toEqual({ does: "confirm", next: next(1) });
    expect(after(asked, { kind: "right", answer: "Yes, its index is 2." })).toEqual({
      askedBack: false,
      result: {
        questionId: "first",
        part: "a",
        question: "Is N normal?",
        answer: "Yes, its index is 2.",
        answerFrom: [message],
        kind: "right",
        outcome: "pass",
        justTaught: false,
        helped: false,
      },
      ending: { questionId: "first", part: "a", question: "Is N normal?", by: "answer" },
    });
  });

  test("a right answer after a hint finishes the first question, then a fresh one is asked", () => {
    const helped = withOpen(asked, { question: smaller.question, tries: 1, helped: true, missed: true });

    expect(moveFor(helped, "right")).toEqual({ does: "ask_afresh", part: 0, unfinished: "Is N normal?" });
    expect(after(helped, { kind: "right", answer: "Two.", asked: another }).open).toEqual({
      ...first,
      id: reply,
      root: another.question,
      question: another.question,
      expects: another.expects,
    });
  });

  test("a right answer with a hint to the first question itself leaves nothing to finish", () => {
    const helped = withOpen(asked, { tries: 1, helped: true });
    expect(moveFor(helped, "right")).toEqual({ does: "ask_afresh", part: 0 });
  });

  test("the reason is asked for once, then given", () => {
    expect(moveFor(asked, "right_no_reason")).toEqual({ does: "ask_reason" });
    const { open, result } = after(asked, { kind: "right_no_reason", answer: "Yes.", asked: smaller });
    expect(open).toEqual({ ...first, askedWhy: true, answered: "Yes.", answerFrom: [message] });
    expect(result).toBeUndefined();

    const waiting = withOpen(asked, open);
    // Not knowing the reason is the same as giving none: the answer itself was right.
    for (const kind of ["right_no_reason", "dont_know"] as const) {
      expect(moveFor(waiting, kind)).toEqual({ does: "give_reason", next: next(1) });
      expect(after(waiting, { kind, answer: "No idea why." })).toMatchObject({
        explained: "a",
        result: { answer: "Yes.\n\nNo idea why.", kind: "right_no_reason", outcome: "not_counted" },
      });
    }
  });

  test("a reason that comes when asked for makes a pass", () => {
    const waiting = withOpen(asked, { askedWhy: true, answered: "Yes." });
    expect(after(waiting, { kind: "right", answer: "It has index 2." }).result).toMatchObject({
      question: "Is N normal?",
      answer: "Yes.\n\nIt has index 2.",
      outcome: "pass",
    });
  });

  test("a wrong reason is exposed by a question, and is a failed reply", () => {
    expect(moveFor(asked, "right_bad_reason")).toEqual({ does: "expose_flaw" });
    expect(after(asked, { kind: "right_bad_reason", answer: "Yes, G is abelian.", asked: smaller })).toMatchObject({
      open: { root: "Is N normal?", question: smaller.question, tries: 1, helped: true, missed: true },
      result: { outcome: "miss" },
    });
  });

  test.each(["wrong", "partial"] as const)("a reply that is %s climbs the ladder", (kind) => {
    const missing = kind === "partial";
    const known = concept(lead, "shaky", "passed");
    expect(moveFor(withOpen(known), kind)).toEqual({ does: "hint", strength: 1, missing });
    expect(moveFor(withOpen(known, { tries: 1 }), kind)).toEqual({ does: "hint", strength: 2, missing });
    expect(moveFor(withOpen(known, { tries: 2 }), kind)).toEqual({ does: "explain_in_full", part: 0 });
  });

  test("not knowing something new has it explained first, then the same question again", () => {
    expect(moveFor(asked, "dont_know")).toEqual({ does: "explain_first", part: 0, again: true });
    const again = after(asked, { kind: "dont_know", answer: "Never met it." });
    expect(again).toMatchObject({ explained: "a", result: { outcome: "miss" } });
    expect(again.open).toEqual({ ...first, justTaught: true });

    // Unless the explanation gave the answer away.
    const easier = after(asked, { kind: "dont_know", answer: "Never met it.", asked: another });
    expect(easier.open).toEqual({
      ...first,
      root: another.question,
      question: another.question,
      expects: another.expects,
      justTaught: true,
    });
  });

  test.each([
    ["another Part has been passed", concept(lead, "untouched", "passed"), 0],
    ["another Part has been explained", concept(lead, "untouched", "shown"), 0],
    ["there was a failed reply", concept(lead, "untouched", "untouched"), 1],
  ])("not knowing gets a hint when %s", (_when, state, tries) => {
    const strength = tries + 1;
    expect(moveFor(withOpen(state, { tries }), "dont_know")).toEqual({
      does: "hint",
      strength,
      missing: false,
    });
  });

  test("not knowing with no question open has the next Part explained", () => {
    const state = concept(lead, "passed", "untouched");
    expect(moveFor(state, "dont_know")).toEqual({ does: "explain_first", part: 1, again: false });
  });

  test("a fact is given, and the open question stays", () => {
    expect(moveFor(asked, "asks_fact")).toEqual({ does: "give_fact", back: true });
    expect(moveFor(concept(lead, "untouched"), "asks_fact")).toEqual({ does: "give_fact", back: false });
    expect(after(asked, { kind: "asks_fact", answer: "What is an index?" })).toEqual({
      open: first,
      askedBack: false,
    });
  });

  test("a side question about why is answered, and the next answer comes straight after an explanation", () => {
    expect(moveFor(asked, "asks_why")).toEqual({ does: "answer_aside" });
    const explained = after(asked, { kind: "asks_why", answer: "Why do cosets matter?" });
    expect(explained).toEqual({ open: { ...first, justTaught: true }, askedBack: false });
    const { result } = after(withOpen(asked, explained.open), { kind: "right", answer: "Yes, index 2." });
    expect(result?.outcome).toBe("not_counted");
  });

  test("why, with nothing open, is asked back once, and then explained", () => {
    const met = concept(lead, "passed", "untouched");
    expect(moveFor(met, "asks_why")).toEqual({ does: "ask_first_idea" });
    const { askedBack, open } = after(met, { kind: "asks_why", answer: "Why?", asked: another });
    expect({ askedBack, open }).toEqual({ askedBack: true, open: undefined });

    expect(moveFor({ ...met, askedBack }, "asks_why")).toEqual({ does: "explain_why", part: 1 });
    const explained = after({ ...met, askedBack }, { kind: "asks_why", answer: "Why?", asked: { ...another, part: 1 } });
    expect(explained).toMatchObject({ askedBack: false, explained: "b", open: { part: "b", justTaught: true } });
  });

  test("why is explained at once when the Concept is new", () => {
    expect(moveFor(concept(lead, "untouched", "untouched"), "asks_why")).toEqual({ does: "explain_why", part: 0 });
  });

  test("the answer is told whenever it is wanted, and closes the question", () => {
    expect(moveFor(asked, "wants_answer")).toEqual({ does: "tell" });
    expect(after(asked, { kind: "wants_answer", answer: "Just tell me", asked: another })).toEqual({
      askedBack: false,
      explained: "a",
      taught: "a",
      result: {
        questionId: "first",
        part: "a",
        question: "Is N normal?",
        answer: "Just tell me",
        answerFrom: [message],
        kind: "wants_answer",
        outcome: "not_counted",
        justTaught: false,
        helped: false,
      },
      ending: { questionId: "first", part: "a", question: "Is N normal?", by: "just_tell_me" },
    });
  });

  test("a dispute is checked again, and changes nothing by itself", () => {
    const tried = withOpen(asked, { tries: 1, helped: true });
    expect(moveFor(tried, "pushback")).toEqual({ does: "check_again" });
    expect(after(tried, { kind: "pushback", answer: "No, you're wrong." })).toEqual({
      open: tried.open,
      askedBack: false,
    });
  });

  test("a Concept opens with a question on its next Part", () => {
    const opening = { ...concept(lead, "passed", "untouched"), opening: true };
    expect(moveFor(opening, "other")).toEqual({ does: "open", part: 1 });
    expect(after(opening, { kind: "other", answer: "Hi", asked: { ...another, part: 1 } }).open).toMatchObject({
      part: "b",
      root: another.question,
      tries: 0,
      justTaught: false,
    });
  });

  test.each(failed)("the third failed reply (%s) is explained in full, then a different question asked", (kind) => {
    const state = withOpen(concept(lead, "untouched", "untouched"), { tries: 2, helped: true });
    expect(moveFor(state, kind)).toEqual({ does: "explain_in_full", part: 0 });
    expect(after(state, { kind, answer: "Er.", asked: another })).toMatchObject({
      explained: "a",
      open: { part: "a", root: another.question, tries: 0, helped: false, justTaught: true, missed: false },
    });
  });
});

describe("when the tutor explains in full", () => {
  const known = concept("learner", "shaky", "passed");
  const does = (explainAfter: State["explainAfter"], tries: number, kind: Kind) =>
    moveFor({ ...withOpen(known, { tries }), explainAfter }, kind).does;

  test.each([1, 2, 3, 4, 5] as const)("after %i failed replies, and not before", (n) => {
    for (const kind of failed) {
      for (let tries = 0; tries < n - 1; tries++) expect(does(n, tries, kind)).not.toBe("explain_in_full");
      expect(does(n, n - 1, kind)).toBe("explain_in_full");
    }
  });

  test("a lower number counts the failed replies there were", () => {
    expect(does(2, 3, "wrong")).toBe("explain_in_full");
  });

  test("only when asked: the second hint repeats, and says that it does", () => {
    const hint = { does: "hint", strength: 2, missing: false };
    const at = (tries: number) => moveFor({ ...withOpen(known, { tries }), explainAfter: "asked" }, "wrong");
    expect(at(1)).toEqual(hint);
    expect(at(2)).toEqual({ ...hint, again: true });
    expect(at(20)).toEqual({ ...hint, again: true });
    const flaw = moveFor({ ...withOpen(known, { tries: 2 }), explainAfter: "asked" }, "right_bad_reason");
    expect(flaw).toEqual({ does: "expose_flaw", again: true });
    expect(does("asked", 20, "wants_answer")).toBe("tell");
  });

  test.each([1, 5, "asked"] as const)("with %s, something new is still explained first when it isn't known", (explainAfter) => {
    const state = { ...withOpen(concept("learner", "untouched", "untouched")), explainAfter };
    expect(moveFor(state, "dont_know")).toEqual({ does: "explain_first", part: 0, again: true });
  });

  test("something wrong that answers no question gets a hint, also with one failed reply", () => {
    const state: State = { ...concept("learner", "passed", "untouched"), explainAfter: 1 };
    expect(moveFor(state, "wrong")).toEqual({ does: "hint", strength: 1, missing: false });
  });

  test("in a Review, one failed reply is then enough to go on", () => {
    const review = { part: 0, next: 1 };
    const state: State = { ...withOpen(concept("tutor", "passed")), review, explainAfter: 1 };
    expect(moveFor(state, "wrong")).toEqual({ does: "explain_in_full", part: 0, next: { to: "next_in_review", part: 1 } });
  });
});

describe("without asking for reasons", () => {
  const start: State = { ...withOpen(concept("tutor", "untouched", "untouched")), asksReasons: false };

  test("the tutor gives the reason at once and goes on, and the answer isn't counted", () => {
    expect(moveFor(start, "right_no_reason")).toEqual({ does: "give_reason", next: { to: "ask", part: 1 } });
    expect(after(start, { kind: "right_no_reason", answer: "Yes.", asked: { ...another, part: 1 } })).toMatchObject({
      explained: "a",
      result: { part: "a", answer: "Yes.", outcome: "not_counted" },
      ending: { by: "answer" },
      open: { part: "b", justTaught: false },
    });
  });

  test("an answer that has its reason is a pass", () => {
    expect(after(start, { kind: "right", answer: "Yes, index 2." }).result?.outcome).toBe("pass");
  });

  test("a reason that was asked for before the change still makes a pass", () => {
    const waiting = withOpen(start, { askedWhy: true, answered: "Yes." });
    expect(after(waiting, { kind: "right", answer: "It has index 2." }).result?.outcome).toBe("pass");
    expect(moveFor(waiting, "dont_know").does).toBe("give_reason");
  });
});

test("small talk and steering: the Learner is followed, or the tutor returns to its question", () => {
  const open = (lead: Lead) => withOpen(concept(lead, "untouched"));
  expect(moveFor(open("learner"), "other")).toEqual({ does: "follow" });
  expect(moveFor(concept("learner", "untouched"), "other")).toEqual({ does: "follow" });
  expect(moveFor(open("tutor"), "other")).toEqual({ does: "return" });
  expect(moveFor(concept("tutor", "shaky", "untouched"), "other")).toEqual({
    does: "go_on",
    next: { to: "ask", part: 1 },
  });
});

test("a question asked because the Learner wanted another one drops the open one without a result", () => {
  const state = withOpen(concept("learner", "untouched", "untouched"), { tries: 1, helped: true });
  const { open, result } = after(state, { kind: "other", answer: "Ask me about b.", asked: { ...another, part: 1 } });
  expect(open).toMatchObject({ part: "b", root: another.question, tries: 0, helped: false });
  expect(result).toBeUndefined();
});

test("the open question put again, as in another language, is not a new one", () => {
  const state = withOpen(concept("learner", "shaky"), { tries: 1, helped: true, missed: true });
  const { open } = after(state, { kind: "other", answer: "In Dutch, please.", asked: { ...smaller, question: "Is N normaal?" } });
  expect(open).toMatchObject({ root: "Is N normal?", question: "Is N normaal?", tries: 1, helped: true, missed: true });
  expect(after(withOpen(state, open), { kind: "right", answer: "Ja." }).result).toBeUndefined();
});

test("a question that is only put in other words keeps its failed replies", () => {
  const state = withOpen(concept("tutor", "untouched"), { tries: 1, helped: true });
  const { open } = after(state, { kind: "asks_fact", answer: "What is an index?", asked: smaller });
  expect(open).toMatchObject({ root: "Is N normal?", question: smaller.question, tries: 1, helped: true });
});

test("a hint without a question of its own leaves the question as it is", () => {
  const { open } = after(withOpen(concept("learner", "shaky")), { kind: "wrong", answer: "No." });
  expect(open).toMatchObject({ root: "Is N normal?", question: "Is N normal?", tries: 1, helped: true });
});

test("a step that was right without a reason still leads back to the question first asked", () => {
  const step = { question: smaller.question, tries: 1, helped: true, askedWhy: true, answered: "Two." };
  const move = moveFor(withOpen(concept("learner", "shaky", "untouched"), step), "dont_know");
  expect(move).toEqual({ does: "give_reason", unfinished: "Is N normal?", next: { to: "offer", part: 1 } });
});

test("a hint on something the tutor never asked is the first step of its ladder", () => {
  const { open, result } = after(concept("learner", "passed", "untouched"), {
    kind: "wrong",
    answer: "Because G is abelian?",
    asked: { ...smaller, part: 1 },
  });
  expect(open).toMatchObject({ part: "b", tries: 1, helped: true, missed: false });
  expect(result).toBeUndefined();
});

describe("what a question gives", () => {
  const start = withOpen(concept("learner", "untouched", "passed"));

  /** Goes through replies to one question, each hint asking something smaller, and lists the results. */
  function resultsOf(state: State, ...kinds: Kind[]) {
    const results = [];
    for (const kind of kinds) {
      const outcome = after(state, { kind, answer: `${kind}.`, asked: failed.includes(kind) ? smaller : undefined });
      if (outcome.result) results.push([outcome.result.kind, outcome.result.outcome]);
      state = { ...state, ...outcome, open: outcome.open };
    }
    return results;
  }

  test.each<[string, Kind[], [Kind, string][]]>([
    ["right at once", ["right"], [["right", "pass"]]],
    ["right once asked for the reason", ["right_no_reason", "right"], [["right", "pass"]]],
    ["wrong", ["wrong"], [["wrong", "miss"]]],
    ["a wrong reason", ["right_bad_reason"], [["right_bad_reason", "miss"]]],
    ["not known", ["dont_know"], [["dont_know", "miss"]]],
    ["wrong twice, which is one miss", ["wrong", "wrong"], [["wrong", "miss"]]],
    ["wrong, then right", ["wrong", "right"], [["wrong", "miss"]]],
    ["wrong, then told", ["wrong", "wants_answer"], [["wrong", "miss"]]],
    ["partly right, and left open", ["partial"], []],
    ["partly right, then right", ["partial", "right"], [["right", "not_counted"]]],
    ["partly right, then wrong", ["partial", "wrong"], [["wrong", "miss"]]],
    ["partly right three times", ["partial", "partial", "partial"], [["partial", "not_counted"]]],
    ["right with no reason", ["right_no_reason", "right_no_reason"], [["right_no_reason", "not_counted"]]],
    ["told", ["wants_answer"], [["wants_answer", "not_counted"]]],
    ["a fact and a dispute on the way", ["asks_fact", "pushback", "right"], [["right", "pass"]]],
    ["left open", ["asks_fact", "other"], []],
  ])("%s", (_name, kinds, results) => {
    expect(resultsOf(start, ...kinds)).toEqual(results);
  });

  test("straight after an explanation, a pass isn't counted but a miss is", () => {
    const taught = withOpen(start, { justTaught: true });
    expect(resultsOf(taught, "right")).toEqual([["right", "not_counted"]]);
    expect(resultsOf(taught, "wrong")).toEqual([["wrong", "miss"]]);
  });

  test("an answer to a hint's smaller question also names the question first asked", () => {
    const { open } = after(start, { kind: "partial", answer: "Maybe.", asked: smaller });
    expect(after(withOpen(start, open), { kind: "wrong", answer: "Three." }).result).toEqual({
      questionId: "first",
      part: "a",
      root: "Is N normal?",
      question: smaller.question,
      answer: "Three.",
      answerFrom: [message],
      kind: "wrong",
      outcome: "miss",
      justTaught: false,
      helped: true,
    });
  });
});

describe("a question asked later, with none in between", () => {
  const told = concept("learner", "untouched", "untouched");
  const later = (kind: Kind, stopped = false) => {
    const { taught, open } = after(withOpen(told), { kind, answer: "?", stopped });
    expect(open).toBeUndefined();
    const chat = { ...told, ...after({ ...told, taught }, { kind: "other", answer: "Hm." }) };
    return (part: number) => after({ ...told, ...chat }, { kind: "other", answer: "Another?", asked: { ...another, part } });
  };

  test.each<[string, Kind, boolean]>([
    ["the answer was told", "wants_answer", false],
    ["an explanation was stopped", "dont_know", true],
  ])("still comes straight after the explanation when %s", (_when, kind, stopped) => {
    const ask = later(kind, stopped);
    expect(ask(0)).toMatchObject({ open: { part: "a", justTaught: true } });
    expect(ask(0).taught).toBeUndefined();
    expect(ask(1).open).toMatchObject({ part: "b", justTaught: false });
  });
});

test("a question on another Part doesn't come straight after an explanation of it", () => {
  const state = withOpen(concept("tutor", "untouched", "untouched"), { tries: 2, helped: true });
  const { open } = after(state, { kind: "wrong", answer: "No.", asked: { ...another, part: 1 } });
  expect(open).toMatchObject({ part: "b", justTaught: false });
});

describe("a reply that was stopped", () => {
  const start = withOpen(concept("tutor", "untouched", "untouched"));

  test("keeps the judgement and opens nothing new", () => {
    expect(after(start, { kind: "right", answer: "Yes.", stopped: true })).toMatchObject({
      result: { outcome: "pass" },
    });
    expect(after(start, { kind: "dont_know", answer: "?", stopped: true })).toMatchObject({
      open: undefined,
      result: { outcome: "miss" },
    });
  });

  test("leaves the question that was open, with one more failed reply", () => {
    const state = withOpen(concept("tutor", "shaky"));
    expect(after(state, { kind: "wrong", answer: "No.", stopped: true }).open).toMatchObject({
      question: "Is N normal?",
      tries: 1,
    });
  });
});

test("a reply that nobody could judge counts for nothing, and nothing after it is a pass", () => {
  const state = withOpen(concept("tutor", "untouched"));
  const { open, result } = after(state, { answer: "Yes.", asked: smaller });
  expect(result).toBeUndefined();
  expect(after(withOpen(state, open), { kind: "right", answer: "Two." }).result?.outcome).toBe("not_counted");
});

test("a reply that nobody could judge may have helped with the question that stays open", () => {
  const state = withOpen(concept("tutor", "untouched"));
  expect(after(state, { answer: "Yes.", stopped: true, asked: smaller }).open).toEqual({ ...first, helped: true });
});

test("a question on a Part that doesn't exist belongs to the one that was meant", () => {
  const state = concept("tutor", "passed", "untouched");
  expect(after(state, { kind: "other", answer: "Go on.", asked: { ...another, part: 7 } }).open?.part).toBe("b");
});

test("the next Part is the first untouched one, then the first not passed", () => {
  const next = (...states: PartState[]) => nextPart(concept("tutor", ...states));
  expect(next("shaky", "passed", "untouched", "untouched")).toBe(2);
  expect(next("passed", "shown", "shaky")).toBe(1);
});

describe("once every Part is passed", () => {
  const passed = { ...concept("tutor", "passed", "passed", "passed"), asked: ["b", "c", "a"] };

  test("the next Part is the one asked about longest ago, until the Concept is mastered", () => {
    expect(nextPart(passed)).toBe(1);
    expect(nextPart(withResult(passed, { part: "b", kind: "right", outcome: "pass" }))).toBe(2);
    expect(nextPart({ ...passed, status: "mastered" })).toBeUndefined();
  });

  test.each([["tutor", "ask"], ["learner", "offer"]] as const)("with the %s leading, the tutor goes on to %s about it again", (lead, to) => {
    const last = withOpen(concept(lead, "untouched", "passed"));
    expect(moveFor(last, "right")).toEqual({ does: "confirm", next: { to, part: 1, again: true } });
  });

  test("the answer that makes the Concept mastered ends the questions", () => {
    // Two passes give 0.87.
    const last = withOpen({ ...concept("tutor", "untouched", "passed"), estimate: 0.87, begun: true });
    expect(moveFor(last, "right")).toEqual({ does: "confirm", next: { to: "mastered" } });
    // An answer that isn't counted leaves its Part to be asked about again.
    expect(moveFor(withOpen(last, { justTaught: true }), "right")).toEqual({ does: "confirm", next: { to: "ask", part: 0 } });
  });
});

describe("once a Concept is mastered", () => {
  // Its Parts have IDs of their own.
  const nextOne: State["next"] = {
    status: "learning",
    estimate: 0.2,
    parts: [{ id: "x", state: "passed" }, { id: "y", state: "untouched" }],
    asked: ["x"],
    onWord: [],
  };
  // Two passes give 0.87, so one more is enough.
  const nearly = (lead: Lead): State => ({
    ...withOpen({ ...concept(lead, "untouched", "passed"), estimate: 0.87, begun: true }),
    next: nextOne,
  });

  test("a tutor who leads opens the next one in the same reply", () => {
    expect(moveFor(nearly("tutor"), "right")).toEqual({ does: "confirm", next: { to: "next_concept", part: 1 } });
    const left = after(nearly("tutor"), { kind: "right", answer: "Yes.", asked: { ...another, part: 1 } });
    expect(left).toMatchObject({ movesOn: true, result: { part: "a", outcome: "pass" } });
    expect(left.open).toEqual({ ...first, id: reply, part: "y", root: another.question, question: another.question, expects: another.expects });
  });

  test("a question there without the number of its Part is on the one that was meant", () => {
    const { open } = after(nearly("tutor"), { kind: "right", answer: "Yes.", asked: { ...another, part: undefined } });
    expect(open?.part).toBe("y");
  });

  test("the tutor stays when the answer isn't enough, or the reply is stopped", () => {
    const wrong = after(nearly("tutor"), { kind: "wrong", answer: "No.", asked: smaller });
    expect(wrong.movesOn).toBeUndefined();
    expect(wrong.open?.part).toBe("a");
    const stopped = after(nearly("tutor"), { kind: "right", answer: "Yes.", stopped: true });
    expect(stopped).toMatchObject({ open: undefined, result: { outcome: "pass" } });
    expect(stopped.movesOn).toBeUndefined();
  });

  test("a tutor who doesn't lead stops there", () => {
    expect(moveFor(nearly("learner"), "right")).toEqual({ does: "confirm", next: { to: "mastered" } });
    expect(after(nearly("learner"), { kind: "right", answer: "Yes." }).movesOn).toBeUndefined();
  });

  test("a tutor who begins to lead goes on, but not from a Concept that has only just been chosen", () => {
    const mastered: State = { ...concept("tutor", "passed", "passed"), status: "mastered", next: nextOne };
    expect(moveFor(mastered, "other")).toEqual({ does: "go_on", next: { to: "next_concept", part: 1 } });
    expect(moveFor({ ...mastered, opening: true }, "other")).toEqual({ does: "open", part: undefined });
    expect(moveFor({ ...mastered, opening: true }, "right")).toEqual({ does: "confirm", next: { to: "mastered" } });
  });
});

test("there is something to do for every kind of message, whatever the state", () => {
  for (const lead of leads) {
    for (const state of [concept(lead, "passed"), concept(lead), withOpen(concept(lead, "passed"))]) {
      for (const kind of KINDS) expect(moveFor(state, kind).does).toBeTruthy();
    }
  }
});
