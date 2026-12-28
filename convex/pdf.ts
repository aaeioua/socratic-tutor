// Used by the page as well, to refuse a file before sending it.

export const UNKNOWN_KIND = 
  "This isn't a PDF, nor a Markdown or text file (.md, .markdown or .txt). The app can't read other kinds so far.";

/** Looks at the start of a file, where a PDF says what it is. Some have a few bytes before it. */
export function isPdf(bytes: Uint8Array) {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}
