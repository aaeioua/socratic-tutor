import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { lettersOf } from "../../convex/bookContents";

/** The Chapters of a text with the headings in each. */
export type Contents = FunctionReturnType<typeof api.textBook.contents>;

/** A heading in the list to go to one, and how many before it in its piece have the same title. */
export type Entry = { piece: number; title: string; isInside: boolean; nth: number };

function entriesOf(contents: Contents): Entry[] {
  const seen = new Map<string, number>();
  return contents
    .flatMap(({ title, piece, headings }) => [
      { title, piece, isInside: false },
      ...headings.map((heading) => ({ ...heading, isInside: true })),
    ])
    .map((entry) => {
      const key = `${entry.piece} ${lettersOf(entry.title)}`;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { ...entry, nth };
    });
}

/** A list of the Chapters with their headings, to go to one of them. */
export function GoTo({ contents, onChoose }: { contents: Contents; onChoose: (entry: Entry) => void }) {
  const entries = entriesOf(contents);
  return (
    <select
      aria-label="Go to a heading"
      // It is a way to go, not where the Learner is, so the same one can be chosen again.
      value=""
      onChange={({ target }) => {
        const entry = entries[Number(target.value)];
        if (entry) onChoose(entry);
      }}
      className="h-8 max-w-40 rounded-md border border-input bg-background px-2 text-sm outline-none thumb:h-11 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <option value="" disabled>
        Contents
      </option>
      {entries.map(({ title, piece, isInside }, i) => (
        // Two headings in one piece may have the same title.
        <option key={`${piece} ${i}`} value={i}>
          {isInside && "\u00a0\u00a0\u00a0"}
          {title}
        </option>
      ))}
    </select>
  );
}
