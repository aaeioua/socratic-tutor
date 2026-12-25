/**
 * Ranks what the text search finds. convex-test only filters, so the tutor would get the
 * first passages of the book that have any of the words. Convex puts those first that fit
 * best, mostly by BM25, and so does this.
 */
import type { Value } from "convex/values";

type Doc = Record<string, Value>;
type Filter = { type: "Search" | "Eq"; fieldPath: string; value: Value };
type QuerySource = { type: string; indexName?: string; filters?: Filter[] };
type Syscalls = {
  syscall: (op: string, args: string) => string;
  asyncSyscall: (op: string, args: string) => Promise<string>;
  jsSyscall: unknown;
};
type Read = { value: Doc | null; done: boolean };

// The usual ones, which Convex's search has too.
const [K1, B] = [1.2, 0.75];
const MAX_WORDS = 16;

/** Has the searches of every convex-test ranked from now on. Call it once there is one. */
export function rankSearches() {
  const of = globalThis as typeof globalThis & { Convex: Syscalls & { ranks?: true } };
  const plain = of.Convex;
  if (plain.ranks) return;
  const searches = new Map<string, { all: number; filters: Filter[]; limit: number; found?: Doc[] }>();

  of.Convex = {
    ranks: true,
    get jsSyscall() {
      return plain.jsSyscall;
    },
    syscall(op, args) {
      if (op !== "1.0/queryStream") return plain.syscall(op, args);
      const { query } = JSON.parse(args) as { query: { source: QuerySource; operators: { limit?: number }[] } };
      const { type, indexName, filters } = query.source;
      if (type !== "Search" || !indexName || !filters) return plain.syscall(op, args);
      const [tableName] = indexName.split(".");
      const everything = { source: { type: "FullTableScan", tableName, order: "asc" }, operators: [] };
      const { queryId: all } = JSON.parse(plain.syscall(op, JSON.stringify({ query: everything }))) as { queryId: number };
      const queryId = `search ${searches.size}`;
      const limit = query.operators.find((one) => one.limit !== undefined)?.limit ?? Infinity;
      searches.set(queryId, { all, filters, limit });
      return JSON.stringify({ queryId });
    },
    async asyncSyscall(op, args) {
      const search = op === "1.0/queryStreamNext" && searches.get((JSON.parse(args) as { queryId: string }).queryId);
      if (!search) return await plain.asyncSyscall(op, args);
      if (!search.found) {
        const docs: Doc[] = [];
        for (;;) {
          const next = JSON.parse(await plain.asyncSyscall(op, JSON.stringify({ queryId: search.all }))) as Read;
          if (next.done || !next.value) break;
          docs.push(next.value);
        }
        search.found = ranked(docs, search.filters).slice(0, search.limit);
      }
      const value = search.found.shift() ?? null;
      return JSON.stringify({ value, done: value === null } satisfies Read);
    },
  };
}

function ranked(docs: Doc[], filters: Filter[]) {
  const wanted = filters.find(({ type }) => type === "Search")!;
  const equal = filters.filter(({ type }) => type === "Eq");
  const texts = docs
    .filter((doc) => equal.every(({ fieldPath, value }) => doc[fieldPath] === value))
    .map((doc) => ({ doc, words: wordsOf(doc[wanted.fieldPath] as string) }));
  const average = texts.reduce((sum, { words }) => sum + words.length, 0) / texts.length;
  const asked = wordsOf(wanted.value as string).slice(0, MAX_WORDS);
  const terms = [...new Set(asked)].map((term) => {
    // Only the last word may be the start of a longer one.
    const fits = (word: string) => (term === asked.at(-1) ? word.startsWith(term) : word === term);
    const having = texts.filter(({ words }) => words.some(fits)).length;
    return { fits, weight: Math.log(1 + (texts.length - having + 0.5) / (having + 0.5)) };
  });
  return texts
    .map(({ doc, words }) => {
      const scores = terms.map(({ fits, weight }) => {
        const count = words.filter(fits).length;
        return (weight * count * (K1 + 1)) / (count + K1 * (1 - B + (B * words.length) / average));
      });
      return { doc, score: scores.reduce((sum, score) => sum + score, 0) };
    })
    .filter(({ score }) => score > 0)
    // Of those that fit equally well, the newest comes first.
    .toReversed()
    .toSorted((a, b) => b.score - a.score)
    .map(({ doc }) => doc);
}

function wordsOf(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
