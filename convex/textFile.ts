// Reads a file as text, or says why it can't be. Used by the page as well, to refuse a file before sending it.

const NOT_TEXT = "This file isn't text, or it is in an encoding that the app doesn't know. Save it as UTF-8, then add it again.";
export const NO_TEXT = "There is no text in this file.";
const TOO_LONG = "This text is larger than 2 MB, which is more than the app can read. Split it into several files.";

// A textbook of 500 pages has about 1 MB. Twice that takes the app some seconds and a few hundred MB of memory.
export const MAX_BYTES = 2_000_000;
// In UTF-16, every second byte of most text is empty. So many tell it apart from other files.
const EMPTY_SHARE = 0.2;
// With more letters beyond the English ones, a file is in another encoding than the Western one.
const FOREIGN_SHARE = 0.4;
// Signs that no Western word has inside it, but that stand for letters in the encodings of other languages.
const SIGN_IN_WORD = /\p{L}[¡¢£¤¥¦¨¯´¸¼¾¿]\p{L}/u;
// A long word without an English letter is in another alphabet.
const FOREIGN_WORD = /(?<!\p{L})(?![A-Za-z])(?:(?![A-Za-z])\p{L}){5}(?!\p{L}*[A-Za-z])/u;
// What Windows puts in the places from 0x80 to 0x9f. Not every Node.js knows it. The gaps stay control characters.
const WINDOWS = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
// No text has other control characters than these, and most other files do.
const CONTROL = /(?![\t\n\f])\p{Cc}/u;

/** The text of a file with plain line ends, or why it can't be read. */
export function textIn(bytes: Uint8Array): { text: string } | { problem: string } {
  if (bytes.length > MAX_BYTES) return { problem: TOO_LONG };
  // Old programs end a file with a sign of its own.
  const text = decoded(bytes)?.replace(/(?![\n\t])\p{Cc}$/u, "").replaceAll(/\r\n?/g, "\n");
  if (text === undefined || CONTROL.test(text)) return { problem: NOT_TEXT };
  return text.trim() === "" ? { problem: NO_TEXT } : { text };
}

function decoded(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodedAs("utf-16le", bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodedAs("utf-16be", bytes);
  const wide = wideEncodingOf(bytes);
  if (wide) return decodedAs(wide, bytes);
  return decodedAs("utf8", bytes) ?? western(bytes);
}

function decodedAs(encoding: string, bytes: Uint8Array) {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** UTF-16 without the mark that it should begin with. */
function wideEncodingOf(bytes: Uint8Array) {
  let [first, second] = [0, 0];
  for (const [i, byte] of bytes.entries()) {
    if (byte !== 0) continue;
    if (i % 2 === 0) first++;
    else second++;
  }
  const enough = (bytes.length / 2) * EMPTY_SHARE;
  if (second > enough && first < second / 4) return "utf-16le";
  if (first > enough && second < first / 4) return "utf-16be";
  return undefined;
}

/** Windows' encoding for Western Europe, which holds Latin-1. */
function western(bytes: Uint8Array) {
  const text = Array.from(bytes, (byte) =>
    byte >= 0x80 && byte < 0xa0 ? WINDOWS.charAt(byte - 0x80) : String.fromCharCode(byte),
  ).join("");
  if (SIGN_IN_WORD.test(text) || FOREIGN_WORD.test(text)) return undefined;
  const letters = text.match(/\p{L}/gu) ?? [];
  const foreign = letters.filter((letter) => letter > "z").length;
  return foreign > letters.length * FOREIGN_SHARE ? undefined : text;
}
