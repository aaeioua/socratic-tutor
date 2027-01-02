// Writes a zip while it is being sent, and reads one from the disk. What is written isn't
// compressed, so its length is known before any file is read. Only one piece of a file is
// in memory at a time.
// The format: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32, createInflateRaw } from "node:zlib";

/** A file to put in, or one that is in there. To put it in, its name must be plain ASCII. `read` must give as many bytes as `size` says. */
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

const AS_IT_IS = 0;
const DEFLATED = 8;
// The last part of a zip: what has a fixed length, and a remark as long as its field allows.
const LONGEST_END = 22 + MANY;
// Far more than a Backup's list needs, and no more than memory holds.
const LONGEST_LIST = 100_000_000;

/** What is in a zip, by the list at its end. Fails if that isn't there, as in one that was cut off. Reading an entry fails if it isn't what was put in. */
export async function entriesIn(file: string): Promise<Entry[]> {
  const open = await fs.open(file);
  try {
    const { size: whole } = await open.stat();
    const at = async (place: number, length: number) => {
      if (place < 0 || length > LONGEST_LIST || place + length > whole) throw new Error(`${file} isn't a whole zip.`);
      const { buffer, bytesRead } = await open.read(Buffer.alloc(length), 0, length, place);
      if (bytesRead !== length) throw new Error(`${file} became shorter.`);
      return buffer;
    };
    const tail = await at(Math.max(0, whole - LONGEST_END), Math.min(whole, LONGEST_END));
    const inTail = tail.lastIndexOf(numbers([END, 4]));
    if (inTail < 0) throw new Error(`${file} has no list of what is in it.`);
    const end = tail.subarray(inTail);
    let count = end.readUInt16LE(10);
    let length = end.readUInt32LE(12);
    let place = end.readUInt32LE(16);
    if (count === MANY || length === LONG || place === LONG) {
      const locator = await at(whole - tail.length + inTail - 20, 20);
      if (locator.readUInt32LE(0) !== PLACE_OF_LONG_END) throw new Error(`${file} doesn't say where its list is.`);
      const long = await at(longIn(locator, 8), 56);
      count = longIn(long, 32);
      length = longIn(long, 40);
      place = longIn(long, 48);
    }
    return entriesOf(file, await at(place, length), count);
  } finally {
    await open.close();
  }
}

function entriesOf(file: string, list: Buffer, count: number) {
  const entries: Entry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (list.readUInt32LE(at) !== LINE) throw new Error(`The list in ${file} is damaged.`);
    const method = list.readUInt16LE(at + 10);
    const sum = list.readUInt32LE(at + 16);
    const nameEnd = at + 46 + list.readUInt16LE(at + 28);
    const extraEnd = nameEnd + list.readUInt16LE(at + 30);
    const [size, packed, place] = longFields(list.subarray(nameEnd, extraEnd), [
      list.readUInt32LE(at + 24),
      list.readUInt32LE(at + 20),
      list.readUInt32LE(at + 42),
    ]);
    const name = list.toString("utf8", at + 46, nameEnd);
    entries.push({ name, size, read: () => contentOf(file, { name, method, sum, size, packed, place }) });
    at = extraEnd + list.readUInt16LE(at + 32);
  }
  return entries;
}

/** Each number, from the longer fields if it didn't fit. Those have only the ones that didn't, in this order. */
function longFields(extra: Buffer, short: [size: number, packed: number, place: number]): typeof short {
  let at = 0;
  while (at + 4 <= extra.length && extra.readUInt16LE(at) !== 1) at += 4 + extra.readUInt16LE(at + 2);
  at += 4;
  const next = (value: number) => {
    if (value !== LONG) return value;
    at += 8;
    return longIn(extra, at - 8);
  };
  const [size, packed, place] = short;
  return [next(size), next(packed), next(place)];
}

type Packed = { name: string; method: number; sum: number; size: number; packed: number; place: number };

async function* contentOf(file: string, { name, method, sum, size, packed, place }: Packed) {
  if (method !== AS_IT_IS && method !== DEFLATED) throw new Error(`${name} is packed in a way that isn't known.`);
  const start = await startOf(file, place);
  let found = 0;
  let length = 0;
  // A stream can't be told to read nothing.
  if (packed > 0) {
    const source = createReadStream(file, { start, end: start + packed - 1 });
    for await (const chunk of (method === DEFLATED ? inflated(source) : source) as AsyncIterable<Buffer>) {
      length += chunk.length;
      // Before all of it is read, because a small file can unpack to one that never ends.
      if (length > size) break;
      found = crc32(chunk, found);
      yield chunk;
    }
  }
  if (length !== size || found !== sum) throw new Error(`${name} isn't what was put in.`);
}

function inflated(source: Readable) {
  const inflate = createInflateRaw();
  // What goes wrong also ends the reading of `inflate`, where it is heard.
  pipeline(source, inflate).catch(() => undefined);
  return inflate;
}

/** Where the content of an entry starts: after its header, which can be longer than the list says. */
async function startOf(file: string, place: number) {
  const open = await fs.open(file);
  try {
    const { buffer, bytesRead } = await open.read(Buffer.alloc(30), 0, 30, place);
    if (bytesRead !== 30 || buffer.readUInt32LE(0) !== HEADER) throw new Error(`${file} has no entry at ${place}.`);
    return place + 30 + buffer.readUInt16LE(26) + buffer.readUInt16LE(28);
  } finally {
    await open.close();
  }
}

const longIn = (bytes: Buffer, at: number) => Number(bytes.readBigUInt64LE(at));
