// The tags that tell a model whose words it is reading.
const MARKERS = "page|learner|tutor";
const MARKER = new RegExp(`<\\s*/?\\s*(?:${MARKERS})\\b(?:[^<>]*>)?`, "gi");

/** Takes the app's own tags out of a Source's text, so that a book can't pass for the app. */
export function withoutMarkers(text: string): string {
  const without = text.replace(MARKER, "");
  // Taking one out can join the halves of another.
  return without === text ? text : withoutMarkers(without);
}
