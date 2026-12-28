// Used by the page as well, to refuse a file before sending it.

export const UNKNOWN_KIND =
  "This isn't a PDF, an EPUB, nor a Markdown or text file (.epub, .md, .markdown or .txt). The app can't read other kinds so far.";

/** Looks at the start of a file, where a PDF says what it is. Some have a few bytes before it. */
export function isPdf(bytes: Uint8Array) {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export const NOT_AN_EPUB = "This file isn't an EPUB, or it is damaged. Download or export it again, then add the new copy.";

/** Whether a file begins as a ZIP archive does, which every EPUB is. */
export function isArchive(bytes: Uint8Array) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
}
