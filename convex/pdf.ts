// Used by the page as well, to refuse a file before sending it.

export const NOT_A_PDF = "This isn't a PDF. The app can only read PDFs so far.";

/** Looks at the start of a file, where a PDF says what it is. Some have a few bytes before it. */
export function isPdf(bytes: Uint8Array) {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}
