/**
 * How data from older versions is made to fit this one. A change to schema.ts that
 * existing records don't fit adds one at the end, tried on a copy of real data, and
 * none is ever changed or taken away. The number of them gives the data its version.
 *
 * server/ reads this file too, so it may import only types.
 */
import type { GenericDataModel, GenericDatabaseWriter, GenericDocument } from "convex/server";
import type { GenericId } from "convex/values";

/**
 * What to do with each record, by table, one table after the other. The table check is
 * off meanwhile, and the types are loose, because schema.ts goes on changing. If one
 * breaks and is put right later, records that the first try did aren't given to it again.
 */
export type Conversion = Record<
  string,
  (db: GenericDatabaseWriter<GenericDataModel>, record: GenericDocument & { _id: GenericId<string> }) => Promise<void>
>;

type Database = GenericDatabaseWriter<GenericDataModel>;

// What version 1 kept, as far as the conversion to version 2 reads it, with the IDs that it adds.
type Stored<Fields> = Fields & { _id: GenericId<string> };
type Message = Stored<{ thread: GenericId<string>; n: number; role: "learner" | "tutor"; shown: string; judged?: { kind: string } }>;
type Open = { id?: string; part: string; root: string; answered?: string; withGap?: string; answerFrom?: GenericId<string>[] };
type Result = {
  type: "result";
  questionId?: string;
  part: string;
  root?: string;
  question: string;
  answer: string;
  kind: string;
  outcome: string;
  message?: GenericId<string>;
};
type Ending = { type: "ending"; questionId?: string; part: string; question: string };
type Entry = Result | Ending | { type: "withdrawal" | "correction" | "edit" | "undo" };
type Logged = Stored<{ entry: Entry }>;
type Thread = Stored<{ project: GenericId<string>; openQuestion?: Open; before?: { openQuestion?: Open } }>;
type Listed = { question: string; questionId?: string; went?: { kind: string; outcome: string } };

// How far back in a Thread the messages of one answer are looked for, and in the results of a Project the ones
// that a list in a shortened Thread goes by. They are only limits on the work.
const MAX_BACK = 100;
const MAX_RESULTS = 2000;

/**
 * The ID of a question from before the app gave them one. Such a question was known by its Part and
 * the words that it was first asked in, so those that had both alike are still one.
 */
const oldQuestion = (part: string, root: string) => `old ${part} ${root}`;

type Range = { eq: (field: string, value: unknown) => Range; lt: (field: string, value: unknown) => Range };

/** A range of an index, which the loose types of a conversion don't know the fields of. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- It is only handed to the database.
const where = (range: (q: Range) => Range) => range as never;

/** A record as the types above have it, which the table it comes from says it is. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Version 1 kept it so.
const as = <Kept>(record: unknown) => record as Kept;

/** The learner messages before this place that an answer, or what there is of one, is made of, oldest first. */
async function messagesOfAnswer(db: Database, thread: GenericId<string>, before: number, answer: string) {
  const earlier = await db
    .query("messages")
    .withIndex("by_thread", where((q) => q.eq("thread", thread).lt("n", before)))
    .order("desc")
    .take(MAX_BACK);
  const found: GenericId<string>[] = [];
  let rest: string | undefined = answer;
  let isPart = false;
  for (const record of earlier) {
    if (rest === undefined) break;
    const { _id, role, shown, judged } = as<Message>(record);
    if (role === "tutor") {
      // The reply asked for the rest of the answer. An aside in between may have the same words.
      isPart = judged?.kind === "right_no_reason" || judged?.kind === "unreadable";
      continue;
    }
    if (!isPart || (rest !== shown && !rest.endsWith(`\n\n${shown}`))) continue;
    found.unshift(_id);
    rest = withoutLast(rest, shown);
  }
  return found;
}

/** What an answer has in front of the last of its messages, if anything. */
function withoutLast(answer: string, last: string) {
  return answer === last ? undefined : answer.slice(0, -`\n\n${last}`.length);
}

/** The messages of a result, which its reply tells. None if a deleted Thread took that along. */
async function messagesOfResult(db: Database, { message, answer }: Result) {
  const reply = message && as<Message | null>(await db.get(message));
  if (!reply) return [];
  const answered = as<Message | null>(
    await db
      .query("messages")
      .withIndex("by_thread", where((q) => q.eq("thread", reply.thread).lt("n", reply.n)))
      .order("desc")
      .first(),
  );
  if (!answered) return [];
  const rest = withoutLast(answer, answered.shown);
  const before = rest === undefined ? [] : await messagesOfAnswer(db, reply.thread, answered.n, rest);
  return [...before, answered._id];
}

/** An open question with its ID, and with the messages of the answer that it waits with. */
async function openWithIds(db: Database, thread: GenericId<string>, before: number, open: Open | undefined) {
  if (!open || open.id !== undefined) return open;
  const waiting = [open.answered, open.withGap].filter((text) => text !== undefined);
  const answerFrom = waiting.length > 0 ? await messagesOfAnswer(db, thread, before, waiting.join("\n\n")) : undefined;
  return { ...open, id: oldQuestion(open.part, open.root), ...(answerFrom && { answerFrom }) };
}

/** Gives results and questions their IDs, in place of being told apart by their words. */
const addIds: Conversion = {
  log: async (db, record) => {
    const { _id, entry } = as<Logged>(record);
    if ((entry.type !== "result" && entry.type !== "ending") || entry.questionId !== undefined) return;
    const questionId = oldQuestion(entry.part, entry.type === "result" ? (entry.root ?? entry.question) : entry.question);
    const answerFrom = entry.type === "result" ? { answerFrom: await messagesOfResult(db, entry) } : {};
    await db.patch(_id, { entry: { ...entry, questionId, ...answerFrom } });
  },

  threads: async (db, record) => {
    const { _id, openQuestion, before } = as<Thread>(record);
    // Where the Thread stood before the Learner's last message goes by what came before that one.
    const last = as<Message | null>(
      await db
      .query("messages")
      .withIndex("by_thread", where((q) => q.eq("thread", _id)))
      .order("desc")
      .filter((q) => q.eq(q.field("role"), "learner"))
      .first(),
    );
    await db.patch(_id, {
      ...(openQuestion && { openQuestion: await openWithIds(db, _id, Number.MAX_SAFE_INTEGER, openQuestion) }),
      ...(before?.openQuestion && {
        before: { ...before, openQuestion: await openWithIds(db, _id, last?.n ?? 0, before.openQuestion) },
      }),
    });
  },

  // After the log, whose results say which question a list means.
  restarts: async (db, record) => {
    const { _id, thread, questions } = as<Stored<{ thread: GenericId<string>; questions: Listed[] }>>(record);
    const of = as<Thread | null>(await db.get(thread));
    if (!of) return;
    const log = await db
      .query("log")
      .withIndex("by_type", where((q) => q.eq("project", of.project).eq("entry.type", "result")))
      .order("desc")
      .take(MAX_RESULTS);
    // The list is of what was asked in this Thread, and other Threads may have asked in the same words.
    const results: Result[] = [];
    for (const { entry } of log.map((one) => as<Logged>(one))) {
      if (entry.type !== "result" || !entry.message) continue;
      if (as<Message | null>(await db.get(entry.message))?.thread === thread) results.push(entry);
    }
    const named = questions.map((one) => {
      const { question, went } = one;
      if (!went) return one;
      const fitting = results.filter(
        ({ root, question: last, kind, outcome }) => (root === question || last === question) && kind === went.kind && outcome === went.outcome,
      );
      const [questionId, ...others] = new Set(fitting.map((result) => result.questionId));
      return questionId !== undefined && others.length === 0 ? { ...one, questionId } : one;
    });
    await db.patch(_id, { questions: named });
  },
};

/** The first one makes version 2 out of version 1. */
export const CONVERSIONS: Conversion[] = [addIds];

/** The version of the data that this app opens. */
export const DATA_VERSION = CONVERSIONS.length + 1;
