// Makes scans for the tests: PDFs whose pages are only pictures, and the files that OCR needs to read them.
import { LiteParse } from "@llamaindex/liteparse";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync, gunzipSync, inflateSync } from "node:zlib";
import { fileOf, makePdf, stream } from "./pdf.ts";
import type { PdfPage } from "./pdf.ts";

const DOTS_PER_INCH = 150;

/** The pages as pictures, as a scanner makes them. */
export async function makeScan(pages: PdfPage[]) {
  const parser = new LiteParse({ dpi: DOTS_PER_INCH, quiet: true });
  const pictures = await parser.screenshot(Buffer.from(makePdf(pages)));
  const kids = pictures.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${kids}]/Count ${pictures.length}>>`];
  for (const [i, { width, height, imageBuffer }] of pictures.entries()) {
    const [across, down] = [width, height].map((dots) => (dots * 72) / DOTS_PER_INCH);
    const [content, picture] = [4 + i * 3, 5 + i * 3];
    const about = `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/DeviceGray/Filter/FlateDecode`;
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${across} ${down}]/Resources<</XObject<</Im ${picture} 0 R>>>>/Contents ${content} 0 R>>`,
      stream(`q ${across} 0 0 ${down} 0 0 cm /Im Do Q`),
      stream(deflateSync(greyOf(imageBuffer, width, height)).toString("latin1"), about),
    );
  }
  return fileOf(objects);
}

/** How light each dot of a PNG in four bytes a dot is, which is how LiteParse draws a page. */
function greyOf(png: Buffer, width: number, height: number) {
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const rows = inflateSync(Buffer.concat(parts));
  const length = width * 4;
  const grey = Buffer.alloc(width * height);
  let above = Buffer.alloc(length);
  for (let y = 0; y < height; y++) {
    const start = y * (length + 1);
    const filter = rows[start];
    const row = rows.subarray(start + 1, start + 1 + length);
    // A PNG gives each byte by its difference from those around it.
    for (let x = 0; x < length; x++) {
      const left = x < 4 ? 0 : row[x - 4]!;
      const up = above[x]!;
      if (filter === 1) row[x]! += left;
      else if (filter === 2) row[x]! += up;
      else if (filter === 3) row[x]! += (left + up) >> 1;
      else if (filter === 4) row[x]! += nearest(left, up, x < 4 ? 0 : above[x - 4]!);
    }
    for (let x = 0; x < width; x++) grey[y * width + x] = row[x * 4]!;
    above = row;
  }
  return grey;
}

function nearest(left: number, up: number, corner: number) {
  const guess = left + up - corner;
  const a = Math.abs(guess - left);
  const b = Math.abs(guess - up);
  const c = Math.abs(guess - corner);
  if (a <= b && a <= c) return left;
  return b <= c ? up : corner;
}

/** What Tesseract needs to read a language, from a package. */
export function languageFile(language: "eng" | "deu") {
  return gunzipSync(fs.readFileSync(`node_modules/@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`));
}

/** A folder for the languages with only English in it, as in a new install. */
export function newLanguagesFolder() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "languages-"));
  fs.writeFileSync(path.join(folder, "eng.traineddata"), languageFile("eng"));
  return folder;
}

const ENGLISH = [
  "A group is a set with an operation that is associative, has an",
  "identity element and gives every element an inverse. The order of",
  "a finite group is the number of its elements. A subgroup is a subset",
  "that is itself a group under the same operation as the whole.",
];
const GERMAN = [
  "Eine Gruppe ist eine Menge mit einer Verknüpfung, die assoziativ ist",
  "und für die es ein neutrales Element gibt. Zu jedem Element gehört",
  "ein Inverses. Die Länge einer Bahn teilt die Ordnung der Gruppe,",
  "und jede Untergruppe enthält das neutrale Element der Gruppe.",
];

/** Pages of a book about groups, with numbers printed at the top from 125 on, and a sentence that says which each is. */
export function groupPages(count: number, language: "english" | "german" = "english"): PdfPage[] {
  const words = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  return Array.from({ length: count }, (_, i) => [
    { text: String(i + 125), x: 520, y: 40, size: 12 },
    ...(language === "german" ? GERMAN : [...ENGLISH, `This is the ${words[i % 10]} page about cosets and their sizes.`]).map(
      (text, line) => ({ text, x: 72, y: 120 + line * 20, size: 13 }),
    ),
  ]);
}
