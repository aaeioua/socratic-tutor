// Writes a zip while it is being sent. Nothing is compressed, so its length is known
// before any file is read, and only one piece of a file is in memory at a time.
// The format: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
import { crc32 } from "node:zlib";

/** A file to put in, under a name in plain ASCII. `read` must give as many bytes as `size` says. */
export type Entry = { name: string; size: number; read: () => AsyncIterable<Uint8Array> };

// From here on, a size or a place needs the longer fields, which not every old program reads.
const LONG = 0xff_ff_ff_ff;
const MANY = 0xff_ff;
// The check sum comes after the content, because it isn't known before.
const SUM_FOLLOWS = 0x8;
// 1 January 1980, the first that a zip can have. A field left empty is a date that some programs refuse.
const DATE = 0x21;

const HEADER = 0x04_03_4b_50;
const FOOTER = 0x08_07_4b_50;
const LINE = 0x02_01_4b_50;
const END = 0x06_05_4b_50;
const LONG_END = 0x06_06_4b_50;
const PLACE_OF_LONG_END = 0x07_06_4b_50;
// The version of the format that a program must know, without the longer fields and with them.
const PLAIN = 20;
const WITH_LONG = 45;

const isLong = ({ size }: Entry) => size >= LONG;

/** How long the whole zip is. */
export function zipLength(entries: Entry[]) {
  let length = 0;
  for (const entry of entries) length += header(entry).length + entry.size + footer(entry, 0).length;
  return length + directory(entries.map((entry) => ({ entry, sum: 0 }))).length;
}

export async function* zipOf(entries: Entry[]) {
  const written = [];
  for (const entry of entries) {
    yield header(entry);
    let sum = 0;
    for await (const chunk of entry.read()) {
      sum = crc32(chunk, sum);
      yield chunk;
    }
    yield footer(entry, sum);
    written.push({ entry, sum });
  }
  // Without this, no program takes it for a whole zip.
  yield directory(written);
}

function header(entry: Entry) {
  const long = isLong(entry);
  const sizes = long ? LONG : 0;
  return Buffer.concat([
    numbers([HEADER, 4], [long ? WITH_LONG : PLAIN, 2], [SUM_FOLLOWS, 2], [0, 2], [0, 2], [DATE, 2], [0, 4], [sizes, 4], [sizes, 4], [entry.name.length, 2], [long ? 20 : 0, 2]),
    Buffer.from(entry.name),
    long ? numbers([1, 2], [16, 2], [0, 8], [0, 8]) : Buffer.alloc(0),
  ]);
}

function footer(entry: Entry, sum: number) {
  const width = isLong(entry) ? 8 : 4;
  return numbers([FOOTER, 4], [sum, 4], [entry.size, width], [entry.size, width]);
}

/** The list of what is inside and where, which a zip ends with. */
function directory(written: { entry: Entry; sum: number }[]) {
  const lines: Buffer[] = [];
  let place = 0;
  for (const { entry, sum } of written) {
    const long = isLong(entry) || place >= LONG;
    const [size, start] = long ? [LONG, LONG] : [entry.size, place];
    lines.push(
      numbers([LINE, 4], [long ? WITH_LONG : PLAIN, 2], [long ? WITH_LONG : PLAIN, 2], [SUM_FOLLOWS, 2], [0, 2], [0, 2], [DATE, 2], [sum, 4], [size, 4], [size, 4]),
      numbers([entry.name.length, 2], [long ? 28 : 0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [start, 4]),
      Buffer.from(entry.name),
      long ? numbers([1, 2], [24, 2], [entry.size, 8], [entry.size, 8], [place, 8]) : Buffer.alloc(0),
    );
    place += header(entry).length + entry.size + footer(entry, sum).length;
  }
  const list = Buffer.concat(lines);
  const count = written.length;
  const long = place >= LONG || list.length >= LONG || count >= MANY;
  const end = place + list.length;
  return Buffer.concat([
    list,
    long
      ? Buffer.concat([
          numbers([LONG_END, 4], [44, 8], [WITH_LONG, 2], [WITH_LONG, 2], [0, 4], [0, 4], [count, 8], [count, 8], [list.length, 8], [place, 8]),
          numbers([PLACE_OF_LONG_END, 4], [0, 4], [end, 8], [1, 4]),
        ])
      : Buffer.alloc(0),
    numbers([END, 4], [0, 2], [0, 2], [long ? MANY : count, 2], [long ? MANY : count, 2], [long ? LONG : list.length, 4], [long ? LONG : place, 4], [0, 2]),
  ]);
}

/** Each as so many bytes, the lowest first. */
function numbers(...fields: [value: number, width: 2 | 4 | 8][]) {
  const bytes = Buffer.alloc(fields.reduce((length, [, width]) => length + width, 0));
  let at = 0;
  for (const [value, width] of fields) {
    if (width === 8) bytes.writeBigUInt64LE(BigInt(value), at);
    else bytes.writeUIntLE(value, at, width);
    at += width;
  }
  return bytes;
}
