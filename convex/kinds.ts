// What kinds of file a Source can be. The page uses this as well.
import type { Doc } from "./_generated/dataModel";

export type SourceKind = Doc<"sources">["kind"];

const ENDINGS: [RegExp, SourceKind][] = [
  [/\.pdf$/i, "pdf"],
  [/\.(?:md|markdown)$/i, "markdown"],
  [/\.txt$/i, "text"],
  [/\.epub$/i, "epub"],
];

/** The ending of a file that the Learner downloads. */
export const ENDING_OF: Record<SourceKind, string> = { pdf: ".pdf", markdown: ".md", text: ".txt", web: ".html", epub: ".epub" };

/** What a file is, by the ending of its name. Any other is taken for a PDF, whose content says if it is one. */
export function kindOf(fileName: string): SourceKind {
  return ENDINGS.find(([ending]) => ending.test(fileName))?.[1] ?? "pdf";
}

/** Whether a Source has pages that the Learner knows. A text, or an EPUB, is kept in numbered pieces in their place. */
export function hasPages(kind: SourceKind) {
  return kind === "pdf";
}

/** Whether a Source is notes or an article, which is seldom written in chapters, and not a book. */
export function isShortText(kind: SourceKind) {
  return kind !== "pdf" && kind !== "epub";
}

export function withoutEnding(fileName: string) {
  const ending = ENDINGS.find(([ending]) => ending.test(fileName))?.[0];
  return ending ? fileName.replace(ending, "") : fileName;
}

/** How many pieces of a text are shown at once at most, which is about as long as the longest Chapter. */
export const MOST_PIECES = 40;

/** How many pages of its own an EPUB can have. */
export const MOST_BOOK_PAGES = 4000;
