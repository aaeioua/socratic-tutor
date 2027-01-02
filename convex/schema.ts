// The tables of the first slice. A later step adds the fields it needs.
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import type { Infer, PropertyValidators } from "convex/values";
import { pageOrigin } from "./savedCopy";
import { tableCheck } from "./tableCheck";

/** Every record has an owner, so every table is made with this. */
function ownedTable<Fields extends PropertyValidators>(fields: Fields) {
  return defineTable({ ...fields, owner: v.string() });
}

/** Why there is no answer, in words for the Learner, and when that will change. */
export const problem = v.object({
  message: v.string(),
  // What to run in the app's folder to put it right.
  command: v.optional(v.string()),
  until: v.optional(v.number()),
  // Only the model that was asked has it. Without this, no model with the same sign-in or key can answer.
  onlyModel: v.optional(v.literal(true)),
  // Every request with the Learner's key or to their Ollama has it, until they put that right or it passes.
  ofKey: v.optional(v.literal(true)),
  // Of those, only the ones to free models.
  onlyFree: v.optional(v.literal(true)),
});

/** The spending limit that the Learner's OpenRouter key has there, in dollars, as it was last seen. */
export const cap = v.object({
  limit: v.number(),
  left: v.number(),
  // How often it starts over. Without one, it never does.
  period: v.optional(v.union(v.literal("daily"), v.literal("weekly"), v.literal("monthly"))),
  resetsAt: v.optional(v.number()),
});

/** How many requests to free models OpenRouter still takes today, as it was last seen, of how many a day. */
export const freeDay = v.object({ left: v.number(), limit: v.number(), resetsAt: v.number() });

/** What OpenRouter says of the Learner's key: whether it has a spending limit, and how much of it and of today's free requests is left if that is known. */
export const keyFound = v.object({ hasCap: v.boolean(), cap: v.optional(cap), free: v.optional(freeDay) });

/** The same as it is kept. */
export const keyKept = keyFound.extend({
  lookedAt: v.optional(v.number()),
  // What the key was used for outside the app in a month, in dollars.
  outside: v.optional(v.object({ month: v.string(), charge: v.number() })),
});

/** What a key was used for this month, in the app and outside it, in dollars. Its mark tells it from others, and can't be turned back into it. */
export const keyUse = v.object({ keyMark: v.string(), thisMonth: v.number() });

/** How much of an allowance is used, in percent, and when it returns. */
const allowanceUse = v.optional(v.object({ used: v.number(), returnsAt: v.optional(v.number()) }));

/** How much of the allowances of the Learner's Claude plan was used when the app last saw it. */
export const claudePlan = v.object({ fiveHours: allowanceUse, week: allowanceUse, seenAt: v.number() });

/**
 * Whether a free model may train on what the Learner sends. Either it takes a request that forbids that, or it
 * refused one. Then the Learner is still to be asked, or has allowed or refused it.
 */
export const training = v.union(v.literal("forbidden"), v.literal("asks"), v.literal("allowed"), v.literal("refused"));

/**
 * What the Learner should know before writing anything: why no model can answer, or
 * when the sign-in ends and what to run in the app's folder before then.
 */
export const access = v.union(
  v.object({ problem }),
  v.object({ endsAt: v.number(), command: v.string() }),
  v.null(),
);

/** How much a model thinks before it answers. Only some on OpenRouter have the first two, and some in Ollama the first. */
export const effortLevel = v.union(v.literal("none"), v.literal("minimal"), v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("xhigh"), v.literal("max"));

/** Who is asked for a model's answers. Without one, it is Claude Code. */
export const provider = v.optional(v.union(v.literal("openrouter"), v.literal("ollama")));

/** The same where the Learner picks one of them, so that Claude needs a name too. */
export const namedProvider = v.union(v.literal("claude"), v.literal("openrouter"), v.literal("ollama"));
export type NamedProvider = Infer<typeof namedProvider>;

/** A model by the name that its provider knows, and how much effort it puts in. Without one, it goes by its own default. */
export const which = v.object({
  provider,
  model: v.string(),
  effort: v.optional(effortLevel),
  // How many tokens the request and its answer may have together. In Ollama the Learner sets it. Without a number, it is plenty.
  context: v.optional(v.number()),
});

/** What a model is listed to cost, in dollars for each token that it gets and for each that it writes. */
export const price = v.object({ input: v.number(), output: v.number() });

/** A model that can be chosen, with the levels of effort that it has. It may have none. */
export const offeredModel = v.object({
  provider,
  model: v.string(),
  levels: v.array(effortLevel),
  readsImages: v.boolean(),
  // The most that it takes, if that is known. It isn't for Claude Code's.
  context: v.optional(v.number()),
  // What a paid one on OpenRouter costs, if it is listed with that.
  price: v.optional(price),
});

/** The one that the Learner chose for a job, as it was reported then. Without an effort, it goes by its own default. */
export const chosenModel = offeredModel.extend({ effort: v.optional(effortLevel) });

/** Those for which the Learner chose one, or its effort. */
export const chosenModels = v.object({
  tutoring: v.optional(chosenModel),
  concept_map: v.optional(chosenModel),
  // Null if none reads pages, so that the app goes by the text in the file.
  reading: v.optional(v.union(chosenModel, v.null())),
});

/** The three jobs that have a model each. */
export const settingJob = v.union(v.literal("tutoring"), v.literal("concept_map"), v.literal("reading"));

/** All that a model is asked for. model.ts says what each is, and spending.ts to which of those three it belongs. */
export const requestJob = v.union(
  v.literal("tutoring"),
  v.literal("judging"),
  v.literal("concept_map"),
  v.literal("reading"),
  v.literal("careful_reading"),
  v.literal("photos"),
);

/** What a request is for. Without a Project, it is a test of a model. */
export const spentOn = v.object({
  project: v.optional(v.id("projects")),
  // If it is to find the Chapter's Concepts, or to read a page that was chosen for it.
  chapter: v.optional(v.id("chapters")),
  // How many it is to read.
  pages: v.optional(v.number()),
  // The job in the app's list that it is a part of. That may be gone by now.
  work: v.optional(v.id("jobs")),
});

/**
 * The jobs that the Learner had go on with another model when theirs couldn't answer, and what was chosen before. Nothing
 * was if `from` isn't there. One is forgotten once its model or effort is changed again.
 */
const switched = v.optional(v.array(v.object({ job: settingJob, from: v.optional(chosenModel) })));

/**
 * An allowance of the Learner's Claude plan that is used up, until it returns. If the plan goes on with paid extra usage,
 * the Learner is asked about that, and then it says whether they allowed it.
 */
export const usedAllowance = v.object({
  // The only one that it is for. Without this, it is for all of Claude's.
  model: v.optional(v.string()),
  until: v.number(),
  extra: v.optional(v.union(v.literal("asks"), v.literal("allowed"), v.literal("refused"))),
});

/** The Learner's Instructions for every Project and for one. Each is empty if there are none. */
export const instructions = v.object({ everyProject: v.string(), project: v.string() });

const role = v.union(v.literal("learner"), v.literal("tutor"));

/** What the Learner can set about how the tutor teaches. policy.ts says what the first two do. */
export const teachingSettings = v.object({
  explainAfter: v.union(v.literal(1), v.literal(2), v.literal(3), v.literal(4), v.literal(5), v.literal("asked")),
  asksReasons: v.boolean(),
  leadsNewThread: role,
});

/** What the tutor can look up before it replies. */
export const lookupKind = v.union(v.literal("search"), v.literal("pages"), v.literal("concept"));

const outcome = v.union(v.literal("pass"), v.literal("miss"), v.literal("not_counted"));

/** What an estimate goes by. */
export const values = v.object({
  // The chance that a Concept is known before any answer.
  prior: v.number(),
  // That it is learned from one answer to the next.
  learn: v.number(),
  // Of a pass without knowing it, and of a miss in spite of knowing it.
  guess: v.number(),
  slip: v.number(),
});

/** Those that were fitted to all answers so far. A model has its own guess and slip, which take in its mistakes. */
export const fitted = v.object({
  prior: v.number(),
  learn: v.number(),
  judges: v.array(v.object({ model: v.string(), guess: v.number(), slip: v.number() })),
});

/** A counted answer, with the exact model that judged it, and when that came into the log. */
export const counted = v.object({ passed: v.boolean(), model: v.string(), loggedAt: v.number() });

const givenPage = v.object({ source: v.id("sources"), page: v.number() });

/** A page that went to the model as a picture. The picture itself isn't kept. */
export const pagePicture = v.object({
  ...givenPage.fields,
  // Its printed number and its Source's tag as they were then, which the picture is labelled with.
  printed: v.string(),
  tag: v.optional(v.string()),
});

// The log refers to a Part by its ID, so the ID is made once with
// crypto.randomUUID() and never changed or used again. A Concept's is its _id.
const partId = v.string();

// Among a Concept's Parts, from 0.
const place = v.number();

/** Where a Chapter teaches a Concept. */
const quote = v.object({
  source: v.id("sources"),
  chapter: v.id("chapters"),
  // Where the words were found, if they were.
  page: v.optional(v.number()),
  words: v.string(),
  // What the tutor is given.
  pages: v.array(v.number()),
});

/** A Concept that a model found in a Chapter: a new one by its place in the list, or one that is on the map. */
const end = v.union(v.number(), v.id("concepts"));
const because = { reason: v.string(), quote: v.string() };
const taught = quote.omit("source", "chapter").fields;

/** What a model found in a Chapter. What it says of a new Concept besides where it was found first is among the matched. */
export const foundInChapter = v.object({
  matched: v.array(v.object({ concept: end, ...taught })),
  concepts: v.array(v.object({ name: v.string(), can: v.string(), parts: v.array(v.string()), ...taught })),
  links: v.array(v.object({ concept: end, prerequisite: end, ...because })),
  // What new ones need from Chapters whose Concepts haven't been found.
  earlier: v.array(v.object({ concept: v.number(), ...because, chapter: v.id("chapters"), section: v.string(), idea: v.string() })),
  // The Concepts that waiting links lead to.
  reliedOn: v.array(v.object({ links: v.array(v.id("links")), concept: end })),
});

/** What a Concept needs. */
const prerequisite = v.union(
  v.object({ concept: v.id("concepts") }),
  // An idea from a section of a Chapter whose Concepts haven't been found yet.
  v.object({ chapter: v.id("chapters"), section: v.string(), idea: v.string() }),
);
// The links that would have closed a loop, so the app dropped them. They are its own, but one of the
// Learner's can be among them when a Concept is brought back.
const dropped = v.array(v.object({ link: v.id("links"), concept: v.id("concepts"), prerequisite: v.id("concepts") }));
const linkChange = {
  link: v.id("links"),
  // Two Concepts that were merged can each have had it, and then they go and come back as one.
  also: v.optional(v.array(v.id("links"))),
  prerequisite,
  dropped,
};

// Which Parts of a Concept say the same as one of the Concept that it was merged into.
const pairs = v.array(v.object({ part: partId, same: partId }));
const mergeChange = {
  other: v.id("concepts"),
  // What that one was called, and all its Parts.
  name: v.string(),
  parts: v.array(v.object({ id: partId, text: v.string() })),
  pairs,
  dropped,
};

const splitChange = {
  // The new Concept, what it was called, and the Parts that went to it.
  other: v.id("concepts"),
  name: v.string(),
  moved: v.array(partId),
  // The Parts and the "Can ..." sentence of the whole.
  parts: v.array(v.object({ id: partId, text: v.string() })),
  can: v.string(),
  // The quotes that both had then. Older edits don't say.
  quotes: v.optional(v.array(quote)),
  dropped,
};

const unmatchChange = {
  // The Concept that a matched Chapter's version became, and what it was called.
  other: v.id("concepts"),
  name: v.string(),
  chapter: v.id("chapters"),
  // All the quotes that there were before.
  quotes: v.array(quote),
  // One that was drafted for a goal can have none before or after.
  taughtFrom: v.object({ from: v.optional(v.id("sources")), to: v.optional(v.id("sources")) }),
  // The links that went to the other, with the Concept that each had at this end.
  links: v.array(v.object({ link: v.id("links"), end: v.union(v.literal("concept"), v.literal("prerequisite")), was: v.id("concepts") })),
  dropped,
};

/** What an edit changes on a Concept. With what there was before, so that it can be taken back. */
export const change = v.union(
  v.object({ does: v.literal("rename"), from: v.string(), to: v.string() }),
  v.object({ does: v.literal("reword"), part: partId, from: v.string(), to: v.string() }),
  v.object({ does: v.literal("add"), part: partId, text: v.string(), place }),
  v.object({ does: v.literal("remove"), part: partId, text: v.string(), place }),
  v.object({ does: v.literal("link"), ...linkChange }),
  v.object({ does: v.literal("unlink"), ...linkChange }),
  // Another Concept was merged into this one, and came apart from it again.
  v.object({ does: v.literal("merge"), ...mergeChange }),
  v.object({ does: v.literal("unmerge"), ...mergeChange }),
  // Some of its Parts went to a new Concept, and came back.
  v.object({ does: v.literal("split"), ...splitChange }),
  v.object({ does: v.literal("unsplit"), ...splitChange }),
  // A Chapter had been taken for this Concept, and its version became one of its own, and was taken for the same again.
  v.object({ does: v.literal("unmatch"), ...unmatchChange }),
  v.object({ does: v.literal("rematch"), ...unmatchChange }),
  // The Concept itself, which is only ever undone by bringing it back.
  v.object({ does: v.literal("delete"), dropped }),
  v.object({ does: v.literal("bring_back"), dropped }),
);

/** The ways in which the Learner's message can be judged. */
const kind = v.union(
  v.literal("right"),
  v.literal("right_no_reason"),
  v.literal("right_bad_reason"),
  v.literal("partial"),
  v.literal("wrong"),
  v.literal("dont_know"),
  v.literal("asks_fact"),
  v.literal("asks_why"),
  v.literal("wants_answer"),
  v.literal("pushback"),
  v.literal("unreadable"),
  v.literal("other"),
);

const judged = v.object({
  kind,
  // The tutor found that it had judged an earlier answer in this Thread wrongly.
  misjudged: v.boolean(),
  // The first words of that answer, if it said which.
  misjudgedAnswer: v.optional(v.string()),
  // The exact model that judged it.
  model: v.string(),
  // Not there if that was the model's own default, nor on one from before the app kept it.
  effort: v.optional(effortLevel),
});

const citation = v.object({
  source: v.id("sources"),
  page: v.number(),
  // From that page, which the Learner doesn't see.
  words: v.string(),
  // Whether the words are really on it, so that they show the place.
  found: v.boolean(),
  // The sentence in the reply that it follows.
  sentence: v.string(),
});

/** What the Learner can say is wrong with a reply. */
export const flagReason = v.union(
  v.literal("judged_wrongly"),
  v.literal("wrong_or_badly_cited"),
  v.literal("not_helpful"),
);

/** What a Review asks one question about. */
const reviewed = v.object({ concept: v.id("concepts"), part: partId });

/** Where a Thread stands in what it teaches. */
const teaching = {
  // The Concept being taught now.
  concept: v.optional(v.id("concepts")),
  // The one that the Learner chose since, which their next message begins.
  chosen: v.optional(v.id("concepts")),
  // The Learner chose the Concept being taught or a Review went on to it, and no reply has opened it yet.
  opening: v.optional(v.literal(true)),
  // The Concept was mastered already when the Thread came to it, so the Learner wants more of it.
  stays: v.optional(v.literal(true)),
  openQuestion: v.optional(
    v.object({
      // policy.ts says how it is made.
      id: v.string(),
      part: partId,
      // The question first asked, which a hint's smaller question must not replace.
      root: v.string(),
      question: v.string(),
      // What a good answer must contain.
      expects: v.string(),
      // Failed replies so far.
      tries: v.number(),
      helped: v.boolean(),
      // The reason has been asked for once.
      askedWhy: v.boolean(),
      // The right answer that the reason was asked for, until the reason comes or doesn't.
      answered: v.optional(v.string()),
      // An answer with a gap from a photo that the tutor has asked about, until it is judged.
      withGap: v.optional(v.string()),
      // The messages that those two came from.
      answerFrom: v.optional(v.array(v.id("messages"))),
      // Asked straight after an explanation of this Part.
      justTaught: v.boolean(),
      // Its one result is in the log already, because that of a wrong answer is logged at once.
      missed: v.boolean(),
      // The Learner edited a message after seeing the reply to it, or then said that its photo was misread.
      // policy.ts says what that does.
      replySeen: v.optional(v.union(v.literal("to_aside"), v.literal("to_answer"))),
    }),
  ),
  // The Learner asked why with no question open, and was asked for a first idea.
  askedBack: v.optional(v.boolean()),
  // The Part explained last, if no question has been asked since.
  taught: v.optional(partId),
  // The Parts that the tutor has explained here.
  explained: v.optional(v.array(partId)),
  // The result that the tutor admitted to be wrong in reply to a message that is edited now.
  admitted: v.optional(v.id("log")),
  // The last question of the Review is done with. Until then, it has got to the Concept being taught.
  reviewDone: v.optional(v.literal(true)),
};

export default defineSchema({
  settings: ownedTable({
    // The one that the browser last reported, by its IANA name.
    timeZone: v.optional(v.string()),
    // That the first run is over, or what it has come to: the provider that the Learner picked, and the one that the models
    // were filled in for, with what tells its key or address from another. Not there before it begins, or if it never does.
    firstRun: v.optional(
      v.union(
        v.literal("over"),
        v.object({
          picked: v.optional(namedProvider),
          filled: v.optional(v.object({ provider: namedProvider, connection: v.optional(v.string()) })),
        }),
      ),
    ),
    // When the last Backup failed, if none has been made since.
    backupFailedAt: v.optional(v.number()),
    // The Learner's Instructions for every Project.
    instructions: v.optional(v.string()),
    // For every Project. modelSettings.ts has those of the other jobs.
    models: v.optional(chosenModels),
    switched,
    usedAllowances: v.optional(v.array(usedAllowance)),
    // There is a key for OpenRouter, and whether it had a spending limit when the app last looked. The key itself is only
    // in Convex's environment. So if this is here without it, a Backup was loaded that can't have had it.
    openRouterKey: v.optional(keyKept),
    // Where the Learner's Ollama is if they entered that, and how much context its models get if that isn't the app's own number.
    ollama: v.optional(v.object({ address: v.optional(v.string()), context: v.optional(v.number()) })),
    // What is known of the free models that were to be asked. One that isn't here is found out about first.
    freeTraining: v.optional(v.array(v.object({ model: v.string(), training }))),
    claudePlan: v.optional(claudePlan),
    // Those that the Learner changed for every Project.
    ...teachingSettings.partial().fields,
  }).index("by_owner", ["owner"]),

  projects: ownedTable({
    name: v.string(),
    // The Source that it is named after, until the Learner names it.
    namedAfter: v.optional(v.id("sources")),
    // What the Learner wants to learn, in their own words.
    goal: v.optional(v.string()),
    // It is named after its goal, until the Learner names it.
    namedByGoal: v.optional(v.literal(true)),
    // The Learner's Instructions for this one.
    instructions: v.optional(v.string()),
    // The numbers that its removed Sources had. No other one gets them, because the tutor knows a Source by its number.
    removedSourceNumbers: v.optional(v.array(v.number())),
    // The models that it has of its own. For the other jobs it follows every Project.
    models: v.optional(chosenModels),
    switched,
    // The settings that it has of its own. In the others it follows every Project.
    ...teachingSettings.partial().fields,
  }).index("by_owner", ["owner"]),

  threads: ownedTable({
    project: v.id("projects"),
    title: v.string(),
    lead: role,
    // The Chapter it was started from.
    chapter: v.optional(v.id("chapters")),
    // Or the job that drafted the Concept Map for the goal it was started from.
    draft: v.optional(v.id("jobs")),
    // It is a Review. It asks about these Parts, in this order. Each time it goes on, up to five more are added,
    // each of another Concept.
    review: v.optional(
      v.object({
        // The Learner's day when it was begun or last went on, counted as in reviewDates. That can go back when they travel.
        day: v.number(),
        // The time of the same.
        begunAt: v.number(),
        items: v.array(reviewed),
        // Those left out because a merge made them another question on the same Concept. Undoing it brings them back.
        repeats: v.optional(v.array(reviewed)),
      }),
    ),
    ...teaching,
    // The same from before the Learner's last message, which an edit of it goes back to.
    // Not there until a message is sent with a version of the app that keeps it.
    before: v.optional(v.object(teaching)),
    // The ideas whose offer the Learner has answered, with yes or no. None of them is offered again here.
    answeredOffers: v.optional(v.array(v.string())),
    // When the Learner last wrote in it.
    usedAt: v.number(),
  })
    .index("by_project", ["project", "usedAt"])
    .index("by_chapter", ["project", "chapter"])
    .index("by_review", ["project", "reviewDone", "review.begunAt"]),

  messages: ownedTable({
    thread: v.id("threads"),
    // Its place in the Thread.
    n: v.number(),
    role,
    // The text as the Learner sees it.
    shown: v.string(),
    // The app sent it to have the tutor begin a Review or go on with one that was done. It shows nothing, and the Learner only sees that it is there
    // if it got no reply.
    beginsReview: v.optional(v.literal(true)),
    // The text as the model gets it or gave it, with the hidden lines.
    sent: v.string(),
    // When that was made, if the message was edited or had waited.
    sentAt: v.optional(v.number()),
    // Who led when the Learner sent it.
    lead: v.optional(role),
    // How the settings for the steps stood then. Not on one from before there were any.
    steps: v.optional(teachingSettings.omit("leadsNewThread")),
    // The Concept whose pages went to the model with it: the first message on it that was answered,
    // or the reply that moved the Thread to it.
    pagesOf: v.optional(v.id("concepts")),
    // The Thread was on that Concept already. The pages went again because another was merged into it, a match undone or another Source chosen.
    pagesAgain: v.optional(v.literal(true)),
    // The Concept that the reply goes on to if this message has the current one mastered,
    // and whether its pages went to the model with it.
    next: v.optional(v.object({ concept: v.id("concepts"), withPages: v.boolean() })),
    // The question that this reply asked to test the Learner. Not on one from before the app kept it.
    asked: v.optional(
      v.object({
        concept: v.id("concepts"),
        // Not on one from before the app kept it.
        part: v.optional(partId),
        question: v.string(),
      }),
    ),
    // The contents lists and the names of the Concepts went to the model with it.
    hasContents: v.optional(v.boolean()),
    // The Learner's Instructions, if they went to the model with it.
    instructions: v.optional(instructions),
    // The pages that the model was given with it, or before it wrote it if it is a reply.
    given: v.optional(v.array(givenPage)),
    // Those of a Concept's pages that went along as pictures, because they have a figure.
    pictures: v.optional(v.array(pagePicture)),
    // What the tutor looked up before it wrote this, oldest first.
    lookups: v.optional(
      v.array(
        v.object({
          by: lookupKind,
          // What the model wrote in place of a reply, and what the app sent back.
          asked: v.string(),
          answer: v.string(),
          // The pages that went along with that as pictures.
          pictures: v.optional(v.array(pagePicture)),
        }),
      ),
    ),
    // On a message that waits: about how many tokens was looked up for it, which leaves less room for the Thread the next time.
    lookupSize: v.optional(v.number()),
    // How the message it answers was judged, once the reply has ended.
    judged: v.optional(judged),
    // What the Learner asked about and isn't on their map, which the app offers to add under this reply.
    offer: v.optional(
      v.object({
        // Its name.
        idea: v.string(),
        // The Chapter that covers it and wasn't started then. Starting that is offered in place of adding it.
        chapter: v.optional(v.id("chapters")),
        declined: v.optional(v.literal(true)),
        // The one that adds it, once the Learner has said yes.
        job: v.optional(v.id("jobs")),
        // What came of that: a new Concept, or one that was there already.
        found: v.optional(v.object({ concept: v.id("concepts"), isNew: v.boolean() })),
      }),
    ),
    // Photos of the Learner's work, which `shown` has the checked text of.
    photos: v.optional(v.array(v.id("_storage"))),
    // The reply that the Learner disputes with this message, by the button under it.
    disputes: v.optional(v.id("messages")),
    // What the Learner said is wrong with this reply. The record of it is in flaggedReplies.
    flagged: v.optional(v.array(flagReason)),
    model: v.optional(v.string()),
    // How much effort that model was asked for, kept as in `judged`.
    effort: v.optional(effortLevel),
    status: v.union(
      v.literal("waiting"),
      v.literal("writing"),
      v.literal("complete"),
      v.literal("stopped"),
      v.literal("cut_off"),
    ),
    // Why it got no reply, or why the reply was cut off.
    problem: v.optional(problem),
    // There until the reply has ended for good, also while a reply that was cut
    // off waits to be written again.
    writing: v.optional(
      v.object({
        attempt: v.number(),
        // The action writing it. Its state shows whether a restart cut it short.
        run: v.id("_scheduled_functions"),
        // The exact model, once it has begun, and its effort.
        model: v.optional(v.string()),
        effort: v.optional(effortLevel),
        // Why there is nothing of it yet. It is asked for again within seconds.
        waitsFor: v.optional(problem),
      }),
    ),
    // One for each "(p. N)" in what is shown, in the same order.
    citations: v.optional(v.array(citation)),
  })
    .index("by_thread", ["thread", "n"])
    // Finds the questions asked on a Concept, in any Thread.
    .index("by_asked", ["asked.concept"])
    // Finds a reply that hasn't ended.
    .index("by_writing", ["writing.attempt"]),

  // Photos that were read and not sent yet. They are kept for a day. Those of a message are in it.
  unsentPhotos: ownedTable({ file: v.id("_storage") }),

  // One each time a Thread got too long for the model. The last one counts.
  restarts: ownedTable({
    thread: v.id("threads"),
    // The `n` of the first message that the model still gets as it was.
    from: v.number(),
    // What it gets in place of those before. It is kept, because it must stay the same until the next restart.
    text: v.string(),
    // What the Learner wrote in those, and the questions with how they went, for the next restart.
    wrote: v.array(v.string()),
    // Without how it went if nothing had come of a question by then.
    // The ID is there with how it went: that of the question whose result says so.
    questions: v.array(
      v.object({ question: v.string(), questionId: v.optional(v.string()), went: v.optional(v.object({ kind, outcome })) }),
    ),
    // The Concept whose pages are in the text, and which those are.
    pagesOf: v.optional(v.id("concepts")),
    given: v.optional(v.array(givenPage)),
    // The ones that go along as pictures.
    pictures: v.optional(v.array(pagePicture)),
    // The Learner's Instructions that are in the text.
    instructions: v.optional(instructions),
  }).index("by_thread", ["thread"]),

  // The log is the record of learning. The status, estimate, review dates and
  // outcomes on a Concept are a copy that can be rebuilt from it.
  log: ownedTable({
    // A refit and a choice on fitting have neither, because they are for every Project. Every other entry has both.
    project: v.optional(v.id("projects")),
    concept: v.optional(v.id("concepts")),
    at: v.number(),
    entry: v.union(
      v.object({
        type: v.literal("result"),
        part: partId,
        // The ID that the question had while it was open.
        questionId: v.string(),
        // The question first asked, if the one answered was only a step towards it.
        root: v.optional(v.string()),
        question: v.string(),
        answer: v.string(),
        // The Learner's messages that it is made of, oldest first. Those of a deleted Thread are gone,
        // and one from before the app kept them may have none.
        answerFrom: v.array(v.id("messages")),
        // How the answer was judged.
        kind,
        outcome,
        // The exact model that judged it, and its effort, kept as in a message's `judged`. Another effort isn't another judge.
        model: v.string(),
        effort: v.optional(effortLevel),
        // Those that were in force when the answer was given. Without any, the app's starting ones were.
        values: v.optional(values),
        // The reply that judged it.
        message: v.optional(v.id("messages")),
        // Whether the question came straight after an explanation of its Part, and whether there had
        // been a hint before this answer. Not on one from before the app kept them.
        justTaught: v.optional(v.boolean()),
        helped: v.optional(v.boolean()),
        // It counts for nothing, because the Learner edited an answer to the question after seeing the reply,
        // or then said that the photo of one was misread.
        replySeen: v.optional(v.literal(true)),
      }),
      // A result counts for nothing any more, because the tutor agreed that it had judged the answer wrongly.
      v.object({
        type: v.literal("withdrawal"),
        result: v.id("log"),
        // Or because the Learner edited the message that it came from, or said that the photo with it
        // was misread. After an edit, the entry may be an ending.
        by: v.optional(v.union(v.literal("edit"), v.literal("misread"))),
      }),
      v.object({
        type: v.literal("correction"),
        says: v.union(v.literal("i_know_this"), v.literal("i_dont_know_this")),
        // The Parts the Concept had then.
        parts: v.array(partId),
        // The one that this is a copy of, for the other of two Concepts that were merged when it was said, or for
        // the whole of one that was split then.
        copyOf: v.optional(v.id("log")),
      }),
      // A question was done with, whether or not it had given its result before. It changes nothing
      // about the Concept. There are none from before the app kept them.
      v.object({
        type: v.literal("ending"),
        part: partId,
        questionId: v.string(),
        // The question first asked.
        question: v.string(),
        // In the last two cases the tutor explained the Part in full.
        by: v.union(v.literal("answer"), v.literal("just_tell_me"), v.literal("limit")),
        // The reply that ended it. Not on one from before the app kept it.
        message: v.optional(v.id("messages")),
      }),
      // The Learner edited the Concept.
      v.object({ type: v.literal("edit"), change }),
      // They took an edit back, by this change. The record goes on as if that edit had never been.
      v.object({ type: v.literal("undo"), edit: v.id("log"), change }),
      // The values were fitted anew, to so many counted answers. They hold for answers given from then on.
      // The last of the answers came into the log at `upTo`.
      v.object({ type: v.literal("refit"), ...fitted.fields, answers: v.number(), upTo: v.number() }),
      // The Learner chose whether the values are fitted, and those to start from. This is how both have been from
      // then on. An earlier refit no longer holds.
      v.object({ type: v.literal("choice"), isOn: v.boolean(), starting: values }),
    ),
  })
    .index("by_project", ["project", "at"])
    .index("by_concept", ["concept", "at"])
    // Finds the corrections in a Project.
    .index("by_type", ["project", "entry.type", "at"])
    // Finds the refits and the Learner's choices on them.
    .index("by_owner", ["owner", "entry.type", "at"])
    // Finds what a reply logged.
    .index("by_message", ["entry.message"])
    // Finds the withdrawal of an entry.
    .index("by_withdrawn", ["entry.result"]),

  concepts: ownedTable({
    project: v.id("projects"),
    name: v.string(),
    // The "Can ..." sentence, which says what a good answer shows.
    can: v.string(),
    parts: v.array(v.object({ id: partId, text: v.string() })),
    quotes: v.array(quote),
    // It was drafted for the Learner's goal or from a Thread, so it needs no Source to stay on the map. A Chapter that teaches it is a match.
    drafted: v.optional(v.literal(true)),
    // The Learner had it added when they asked about it in a Thread. Such a one is drafted too.
    fromThread: v.optional(v.literal(true)),
    // The Source whose Chapter was started last, or none if those that taught it were removed. taughtFrom.ts says
    // when another one is used.
    taughtFrom: v.optional(v.id("sources")),
    // When it last lost pages with a removed Source, or got some again after it had lost them all.
    pagesChangedAt: v.optional(v.number()),
    // Those that the Learner chose, the latest last. That counts, or the one before it once its pages here are gone.
    // With the time from which the one that counts does.
    chosenSources: v.optional(v.object({ sources: v.array(v.id("sources")), at: v.number() })),
    status: v.union(v.literal("not_started"), v.literal("learning"), v.literal("mastered")),
    estimate: v.number(),
    // Since it was first mastered, the day from which each Part is Due, in days from 1 January 1970
    // on the Learner's calendar. Without a day, the Part was missed and not passed since.
    reviewDates: v.optional(v.array(v.object({ part: partId, on: v.optional(v.number()) }))),
    // The counted answers that the values are fitted to, oldest first, with a list for this Concept and one for
    // each merged into it. outcomes.ts says which are left out. Not there if there are none.
    outcomes: v.optional(v.array(v.array(counted))),
    // The Learner deleted it. It is out of sight until they bring it back, and no Chapter makes it anew.
    deleted: v.optional(v.literal(true)),
    // It was merged into another one, which goes by what this has as well. Everything else here stays as
    // it was, for when that is undone.
    // One that was split off and isn't any more is merged into what it came from.
    merged: v.optional(v.object({ into: v.id("concepts"), pairs, at: v.number() })),
    // It was split off another one with these Parts. What is answered on them goes on being logged where it was before.
    split: v.optional(v.object({ from: v.id("concepts"), parts: v.array(partId), at: v.number() })),
    // It is a Chapter's version of what had been matched to another one, which the Learner said isn't the same.
    // The Chapter isn't matched to that again. Once this was undone, it may be.
    unmatched: v.optional(
      v.object({ from: v.id("concepts"), chapter: v.id("chapters"), at: v.number(), undone: v.optional(v.literal(true)) }),
    ),
  })
    .index("by_project", ["project"])
    // Tells those on the map from the deleted ones and from those that were merged into another.
    .index("by_shown", ["project", "merged.into", "deleted"])
    // Finds those that were split off another.
    .index("by_split", ["project", "split.from"])
    // Finds those that the Learner said aren't the same as another.
    .index("by_unmatched", ["project", "unmatched.from"]),

  links: ownedTable({
    project: v.id("projects"),
    // The Concept that needs the Prerequisite.
    concept: v.id("concepts"),
    prerequisite,
    // Both are empty if the Learner added it.
    reason: v.string(),
    quote: v.string(),
    addedBy: v.union(v.literal("app"), v.literal("learner")),
    // The Chapter that it came with, or that said which Concept the idea is. Not on one from before the app kept it.
    givenBy: v.optional(v.id("chapters")),
    // Or that it came with a Concept that was drafted.
    drafted: v.optional(v.literal(true)),
    // It stands for a way through deleted Concepts, and goes once they are back. bridges.ts keeps these.
    bridge: v.optional(v.literal(true)),
    // It isn't on the map any more, but an undo can bring it back: the Learner removed it,
    // so no Chapter adds it again, or the app dropped it until it closes no loop any more.
    // One of a deleted Concept isn't on the map either, but that isn't noted here.
    gone: v.optional(v.union(v.literal("removed"), v.literal("dropped"))),
    // The one that this was made from when a Concept was split, so that both halves have it.
    copyOf: v.optional(v.id("links")),
  })
    .index("by_project", ["project"])
    // Finds the links that wait for a Chapter's Concepts.
    .index("by_chapter", ["prerequisite.chapter"]),

  sources: ownedTable({
    project: v.id("projects"),
    name: v.string(),
    kind: v.union(v.literal("pdf"), v.literal("markdown"), v.literal("text"), v.literal("web"), v.literal("epub")),
    // Of a web page, the saved copy with its pictures in it.
    file: v.id("_storage"),
    // Of a web page.
    page: v.optional(pageOrigin),
    status: v.union(
      v.literal("waiting"),
      v.literal("reading"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    // Why it can't be read, in words for the Learner.
    problem: v.optional(v.string()),
    pageCount: v.optional(v.number()),
    // How many of them have been read and saved so far.
    pagesRead: v.optional(v.number()),
    // Those that the vision model has to read, once the app has looked through the whole file for them.
    pagesToRead: v.optional(v.array(v.number())),
    // It has no text of its own, so its pages are read by OCR in these languages. languages.ts has their names.
    scan: v.optional(v.object({ languages: v.array(v.string()) })),
  }).index("by_project", ["project"]),

  chapters: ownedTable({
    source: v.id("sources"),
    n: v.number(),
    title: v.string(),
    kind: v.union(
      v.literal("chapter"),
      v.literal("answers"),
      v.literal("index"),
      v.literal("other"),
    ),
    firstPage: v.number(),
    lastPage: v.number(),
    // The numbers printed on those two pages.
    first: v.string(),
    last: v.string(),
    // From the book's outline, or its headings. Not on one found before the app kept them.
    sections: v.optional(
      v.array(
        v.object({
          title: v.string(),
          // How deep it is below the others, counted as the book does.
          level: v.number(),
          // The number printed on its first page.
          first: v.string(),
        }),
      ),
    ),
    // How many characters its pages have. Not on one found before the app kept it.
    length: v.optional(v.number()),
    conceptsFound: v.boolean(),
  }).index("by_source", ["source", "n"]),

  pages: ownedTable({
    source: v.id("sources"),
    // The PDF's own count, or that of the pieces of a text. Every other table gives a page by this number.
    n: v.number(),
    // The number printed on the page. A piece of a text has its count, which only the tutor sees.
    printed: v.string(),
    // The heading that a piece of a text begins under, if there is one. The Learner sees that instead.
    heading: v.optional(v.string()),
    // LiteParse's text, or a text's own.
    text: v.string(),
    // The vision model's text.
    vision: v.optional(v.object({ text: v.string(), model: v.string() })),
    // Its texts before the page was read again, the latest first. A Thread keeps what it was sent, and can cite that.
    earlier: v.optional(v.array(v.string())),
    // Whether the vision model has read it. After two bad readings it may have errors.
    status: v.union(v.literal("waiting"), v.literal("read"), v.literal("may_have_errors")),
  })
    .index("by_source", ["source", "n"])
    .index("by_status", ["source", "status", "n"])
    .index("by_printed", ["source", "printed", "n"]),

  // Kept apart from pages so that reading a page's text doesn't load them. A page
  // with very many pieces has several records.
  positions: ownedTable({
    source: v.id("sources"),
    page: v.number(),
    items: v.array(
      v.object({
        text: v.string(),
        x: v.number(),
        y: v.number(),
        width: v.number(),
        height: v.number(),
      }),
    ),
  }).index("by_source", ["source", "page"]),

  // The pages of an EPUB as the book has them, each cleaned and in a file of its own with its pictures. The Learner
  // reads these. What the model gets of them is in `pages`, in the pieces from the first to the last.
  bookPages: ownedTable({
    source: v.id("sources"),
    first: v.number(),
    last: v.number(),
    file: v.id("_storage"),
    // What the book's own list of contents has in it, with the place of each entry in that list.
    outline: v.array(v.object({ n: v.number(), level: v.number(), title: v.string(), piece: v.number() })),
  }).index("by_source", ["source", "first"]),

  passages: ownedTable({
    project: v.id("projects"),
    source: v.id("sources"),
    page: v.number(),
    // Its place on the page.
    n: v.number(),
    text: v.string(),
  })
    .index("by_source", ["source", "page", "n"])
    .searchIndex("search", { searchField: "text", filterFields: ["project"] }),

  jobs: ownedTable({
    project: v.id("projects"),
    // Every job is for one, but those that draft Concepts.
    source: v.optional(v.id("sources")),
    task: v.union(
      // For the goal as it was when the Learner asked for that.
      v.object({ kind: v.literal("draft_map"), goal: v.string() }),
      // Adds the idea that was offered under this reply.
      v.object({ kind: v.literal("add_concept"), reply: v.id("messages") }),
      v.object({ kind: v.literal("read_text") }),
      // Gets the languages that a scan is to be read again in, and then has that done.
      v.object({ kind: v.literal("get_languages"), languages: v.array(v.string()) }),
      v.object({ kind: v.literal("find_chapters") }),
      v.object({
        kind: v.literal("find_concepts"),
        chapter: v.id("chapters"),
        // They were found before, and the Learner has them looked for again. The Chapter keeps its first job as well.
        again: v.optional(v.literal(true)),
      }),
      v.object({
        kind: v.literal("choose_pages"),
        chapter: v.id("chapters"),
        // They are to be read again, with those that were read before, and by which model.
        again: v.optional(v.object({ stronger: v.boolean() })),
      }),
      // Chooses among the whole book's pages, and has none read.
      v.object({ kind: v.literal("choose_book_pages") }),
      v.object({
        kind: v.literal("read_page"),
        page: v.number(),
        // The Chapter that it was chosen for. Not on one that is read again, or for the whole book.
        chapter: v.optional(v.id("chapters")),
        // When the Learner had it read again. The pages of one press have the same time.
        againAt: v.optional(v.number()),
        // By the model for tutoring.
        stronger: v.optional(v.literal(true)),
      }),
    ),
    status: v.union(
      v.literal("waiting"),
      v.literal("running"),
      // Put off, mostly because no model can answer. It goes back to waiting by itself.
      v.literal("paused"),
      v.literal("done"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    // How many of them were cut short or came to nothing. A pause isn't one.
    broken: v.optional(v.number()),
    // The action doing it. Its state shows whether a restart cut it short.
    run: v.optional(v.id("_scheduled_functions")),
    // The model that its last try asked, or that it is paused for.
    asks: v.optional(which),
    // Why it is paused, or why no model answered one that isn't tried again by itself.
    waitsFor: v.optional(problem),
    // Why it failed, in words for the Learner.
    problem: v.optional(v.string()),
    // The reply to the first of its two requests, so that it isn't paid for twice.
    firstReply: v.optional(v.string()),
    // And the last page that it was about.
    firstReplyTo: v.optional(v.number()),
    // In a scan, the first page that OCR is still to read, and how many before it have text that can be read.
    ocr: v.optional(v.object({ nextPage: v.number(), legible: v.number() })),
    // In a Chapter too long for one request, the first page still to do.
    fromPage: v.optional(v.number()),
    // What the pages before that gave, if the Concepts are looked for again. It goes on the map with the rest.
    found: v.optional(foundInChapter),
    // What finding the Concepts again has changed: how many are new, stayed and went. Or drafting a map: how many are
    // new, and how many were on it already.
    outcome: v.optional(v.object({ added: v.number(), stayed: v.number(), went: v.number() })),
    // A page has been read badly once.
    misread: v.optional(v.literal(true)),
    // A page that got no answer, although others have since.
    othersAnswered: v.optional(v.literal(true)),
    // When the Learner opened the page while it waited, which puts it first.
    openedAt: v.optional(v.number()),
    // When the Learner pressed the button that had this done for the whole book. All jobs of one press have the
    // same time. Not on one that the Learner started by itself, nor once they do so while it waits.
    forBook: v.optional(v.number()),
    // When the Learner started the Chapter whose Concepts the button had found or begun to find.
    startedAt: v.optional(v.number()),
  })
    // The Learner's own come before those for the whole book.
    .index("by_status", ["status", "task.kind", "openedAt", "forBook"])
    // The same among the pages of one Project that one model reads.
    .index("by_reader", ["status", "task.kind", "project", "task.stronger", "openedAt", "forBook"])
    .index("by_project", ["project"])
    .index("by_chapter", ["task.chapter", "task.kind"])
    .index("by_source", ["source", "task.kind", "task.page"]),

  // A copy of all that a checking case is made from, so it doesn't change with the Thread.
  flaggedReplies: ownedTable({
    project: v.id("projects"),
    // Not on one from before the app kept it. Its message is still there.
    thread: v.optional(v.id("threads")),
    // An edit may have replaced it since.
    message: v.id("messages"),
    // When it was begun. Not on one from before the app kept it.
    repliedAt: v.optional(v.number()),
    reasons: v.array(flagReason),
    // The exact model. Not on a reply that was stopped before the app kept it.
    model: v.optional(v.string()),
    effort: v.optional(effortLevel),
    // As the Learner saw it, and as the model wrote it.
    reply: v.object({
      shown: v.string(),
      sent: v.string(),
      judged: v.optional(judged),
      citations: v.optional(v.array(citation)),
    }),
    // Those that the model still had as they were. A text in the request stands for any before them.
    turnsBefore: v.array(v.object({ role, shown: v.string(), judged: v.optional(judged) })),
    // What the model was sent for the reply, with what it looked up. The system prompt is the one in use when it was flagged.
    request: v.object({
      system: v.string(),
      // With how many photos went with each, and which pages as pictures. They themselves aren't kept.
      messages: v.array(
        v.object({ role, text: v.string(), photos: v.optional(v.number()), pictures: v.optional(v.array(pagePicture)) }),
      ),
    }),
  })
    .index("by_project", ["project"])
    .index("by_thread", ["thread"])
    .index("by_message", ["message"]),

  // What a model made of known answers. Nothing else in the app goes by it.
  modelTests: ownedTable({
    // With one answer, because the model was just chosen.
    isShort: v.boolean(),
    // What was set when it began.
    which,
    // "ended" is for a reason that `problem` gives.
    status: v.union(v.literal("running"), v.literal("complete"), v.literal("stopped"), v.literal("ended")),
    // The action that asks about the next answer.
    run: v.optional(v.id("_scheduled_functions")),
    // With the words that were sent, because a later version of the app may have others.
    answers: v.array(
      v.object({
        // In knownAnswers.ts.
        id: v.string(),
        question: v.string(),
        answer: v.string(),
        isRight: v.boolean(),
        came: v.union(
          // What the model wrote, with the hidden lines, which exact one it was, and how long that took.
          v.object({ sent: v.string(), model: v.string(), ms: v.number() }),
          // Why there is no reply to this one, though there may be to others.
          v.object({ problem }),
        ),
      }),
    ),
    problem: v.optional(problem),
  }).index("by_owner", ["owner", "isShort"]),

  // One for each request that a model took. They stay when what they were for is deleted.
  costs: ownedTable({
    ...spentOn.fields,
    job: requestJob,
    // What was asked for.
    provider,
    model: v.string(),
    effort: v.optional(effortLevel),
    // In dollars, if it was charged and that is known.
    charge: v.optional(v.number()),
    // OpenRouter's ID of the answer, while the app is still to find out what that was charged.
    generation: v.optional(v.string()),
    // The mark of the OpenRouter key that paid.
    keyMark: v.optional(v.string()),
  })
    .index("by_generation", ["generation"])
    // Finds what one model was charged for one job.
    .index("by_model", ["owner", "job", "provider", "model", "effort"])
    .index("by_work", ["work"]),

  // What the costs of a month come to, for each Project, job, kind of provider and key.
  spending: ownedTable({
    // In UTC, such as "2027-01".
    month: v.string(),
    project: v.optional(v.id("projects")),
    // What the Project was called, once it is deleted.
    lastName: v.optional(v.string()),
    job: settingJob,
    kind: v.union(v.literal("paid"), v.literal("free"), v.literal("ollama"), v.literal("claude")),
    keyMark: v.optional(v.string()),
    requests: v.number(),
    charge: v.number(),
  })
    .index("by_month", ["owner", "month", "project", "job", "kind", "keyMark"])
    .index("by_project", ["project"]),

  // One record. server/install.ts reads it before any functions are loaded.
  version: ownedTable({
    // The number of conversions that it has been through, and one.
    data: v.number(),
    // How far the next one has got: the table, and the ID of its last record that is done.
    conversion: v.optional(
      v.object({ to: v.number(), table: v.string(), cursor: v.union(v.string(), v.null()) }),
    ),
  }),
}, { schemaValidation: tableCheck });
