// Makes small PDFs for the tests, so that no book has to be kept with the code.

/** A piece of text, with its distance in points from the left and top edges, and its size. */
export type Piece = { text: string; x: number; y: number; size?: number };

export type PdfPage = Piece[];

type Options = {
  /** The numbers a PDF reader shows, such as `<</S/r>>`, by the index of their first page. */
  labels?: Record<number, string>;
  /** The book's own contents list, by the index of the page each entry opens. */
  outline?: { level: number; title: string; page: number }[];
  /** Draws a picture over each page and hides the text, as in a scan that was read by OCR. Or only over some, by their index. */
  scan?: boolean | number[];
  /** What the file says about its protection. Nothing is really encrypted. */
  encrypt?: string;
  /** Width and height in points, for a page larger than a letter. */
  size?: [number, number];
  /** The width of a page that is to differ from the others, by its index. */
  widths?: Record<number, number>;
  /** Extra bytes, to make the file large. */
  padding?: number;
};

/** Asks for a password, because its made-up keys don't fit an empty one. */
export const NEEDS_PASSWORD = `/Filter/Standard/V 1/R 2/P -4/O<${"11".repeat(32)}>/U<${"22".repeat(32)}>`;

/** The scheme that Adobe's protected ebooks use. */
export const COPY_PROTECTED = "/Filter/EBX_HANDLER/V 4/Length 128";

export function makePdf(pages: PdfPage[], options: Options = {}): Uint8Array<ArrayBuffer> {
  const { labels, outline = [], scan = false, encrypt, padding = 0, size = [612, 792], widths } = options;
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);

  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const labelled = Object.entries(labels ?? {}).map(([index, label]) => `${index} ${label}`);
  // Its objects come after the pages, so that the numbers above them hold.
  const root = 5 + pages.length * 2;
  const contents = outline.length > 0 ? `/Outlines ${root} 0 R` : "";
  add(`<</Type/Catalog/Pages 2 0 R${contents}${labels ? `/PageLabels<</Nums[${labelled.join(" ")}]>>` : ""}>>`);
  add(`<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`);
  // Only for letters such as ü, because with it LiteParse reads some signs otherwise.
  const encoding = /[^\0-\u007f]/.test(JSON.stringify(pages)) ? "/Encoding/WinAnsiEncoding" : "";
  add(`<</Type/Font/Subtype/Type1/BaseFont/Helvetica${encoding}>>`);
  add(stream("\u00c0", "/Type/XObject/Subtype/Image/Width 1/Height 1/BitsPerComponent 8/ColorSpace/DeviceGray"));
  for (const [i, page] of pages.entries()) {
    const [width, height] = [widths?.[i] ?? size[0], size[1]];
    const isScan = Array.isArray(scan) ? scan.includes(i) : scan;
    const picture = isScan ? `q ${width} 0 0 ${height} 0 0 cm /Im Do Q\n` : "";
    const text = page.map(({ text, x, y, size = 10 }) => {
      const escaped = text.replaceAll(/[\\()]/g, String.raw`\$&`);
      return `BT ${isScan ? "3 Tr " : ""}/F ${size} Tf ${x} ${height - y} Td (${escaped}) Tj ET`;
    });
    const resources = "/Resources<</Font<</F 3 0 R>>/XObject<</Im 4 0 R>>>>";
    add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]${resources}/Contents ${6 + i * 2} 0 R>>`);
    add(stream(picture + text.join("\n")));
  }
  if (outline.length > 0) {
    // The entries under an entry, or under the list itself, which is entry -1.
    const parentOf = (i: number) => outline.findLastIndex((one, j) => j < i && one.level < outline[i]!.level);
    const under = (parent: number) => outline.map((_, i) => i).filter((i) => parentOf(i) === parent);
    const at = (i: number) => `${root + 1 + i} 0 R`;
    const ends = (entries: number[]) =>
      entries.length > 0 ? `/First ${at(entries[0]!)}/Last ${at(entries.at(-1)!)}/Count ${entries.length}` : "";
    add(`<</Type/Outlines${ends(under(-1))}>>`);
    for (const [i, { title, page }] of outline.entries()) {
      const beside = under(parentOf(i));
      const [before, after] = [beside[beside.indexOf(i) - 1], beside[beside.indexOf(i) + 1]];
      const links = `${before === undefined ? "" : `/Prev ${at(before)}`}${after === undefined ? "" : `/Next ${at(after)}`}`;
      add(`<</Title(${title})/Parent ${at(parentOf(i))}${links}${ends(under(i))}/Dest[${5 + page * 2} 0 R/Fit]>>`);
    }
  }
  if (padding > 0) add(stream("0".repeat(padding)));
  if (encrypt) add(`<<${encrypt}>>`);

  return fileOf(objects, encrypt ? `/Encrypt ${objects.length} 0 R/ID[<00><00>]` : "");
}

/** A PDF of these objects, of which the first is its catalog. */
export function fileOf(objects: string[], protection = ""): Uint8Array<ArrayBuffer> {
  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const end = `trailer\n<</Size ${objects.length + 1}/Root 1 0 R${protection}>>`;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}${end}\nstartxref\n${file.length}\n%%EOF\n`;
  // Every character is one byte, so the offsets above are right.
  return new Uint8Array(Buffer.from(file, "latin1"));
}

export function stream(content: string, about = "") {
  return `<<${about}/Length ${content.length}>>stream\n${content}\nendstream`;
}

/** A page of running text, ten words a line. */
export function prose(words: string[]): PdfPage {
  const lines: PdfPage = [];
  for (let i = 0; i < words.length; i += 10) {
    lines.push({ text: words.slice(i, i + 10).join(" "), x: 72, y: 100 + lines.length * 12 });
  }
  return lines;
}

/** Different words, so that a test can tell where a passage begins and ends. */
export function numberedWords(count: number, prefix = "word"): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
}
