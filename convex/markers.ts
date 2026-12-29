// The tags that tell a model whose words it is reading. A book's own tags, such as
// those in a chapter on HTML, must stay, so new ones need names that no book prints.
const MARKERS =
  "page|concept_pages|book_contents|passages|passage|thread_state|what_to_do|earlier_messages|disputed|learner_instructions|learner_goal|learner|tutor|turn|reply|judge|find|asked";
const MARKER = new RegExp(`<\\s*/?\\s*(?:${MARKERS})\\b(?:[^<>]*>)?`, "gi");

/** Takes the app's own tags out of a Source's text, so that a book can't pass for the app. */
export function withoutMarkers(text: string): string {
  const without = text.replaceAll(MARKER, "");
  // Taking one out can join the halves of another.
  return without === text ? text : withoutMarkers(without);
}
