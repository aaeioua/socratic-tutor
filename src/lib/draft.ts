import type { Id } from "../../convex/_generated/dataModel";

/** A photo in the message box, as a `data:` address. */
export type AddedPhoto = {
  key: number;
  picture: string;
  /** What was read in it, a line each, as the Learner has corrected it. Null if nothing could be read. */
  read?: { photo: Id<"unsentPhotos">; lines: string[] } | null;
};

export type Draft = { text: string; photos: AddedPhoto[] };

// A phone may drop the page while its camera is open, and load it again afterwards. So what
// is in the message box is kept for that long, in this tab alone.
const nameOf = (path: string) => `draft:${path}`;

export function keepDraft(path: string, draft: Draft) {
  for (const one of [draft, { ...draft, photos: [] }]) {
    try {
      return sessionStorage.setItem(nameOf(path), JSON.stringify(one));
    } catch {
      // It is more than the browser keeps.
    }
  }
}

export function keptDraft(path: string): Draft {
  const kept = sessionStorage.getItem(nameOf(path));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Written by keepDraft.
  return kept === null ? { text: "", photos: [] } : (JSON.parse(kept) as Draft);
}

export function forgetDraft(path: string) {
  sessionStorage.removeItem(nameOf(path));
}
