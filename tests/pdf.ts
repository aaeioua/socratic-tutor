// Makes small PDFs for the tests, so that no book has to be kept with the code.

/** A piece of text, with its distance in points from the left and top edges. */
export type Piece = { text: string; x: number; y: number };

export type PdfPage = Piece[];

type Options = {
  /** The numbers a PDF reader shows, such as `<</S/r>>`, by the index of their first page. */
  labels?: Record<number, string>;
  /** Draws a picture over each page and hides the text, as in a scan that was read by OCR. */
  scan?: boolean;
  /** What the file says about its protection. Nothing is really encrypted. */
  encrypt?: string;
  /** Width and height in points, for a page larger than a letter. */
  size?: [number, number];
  /** Extra bytes, to make the file large. */
  padding?: number;
};

/** Asks for a password, because its made-up keys don't fit an empty one. */
export const NEEDS_PASSWORD = `/Filter/Standard/V 1/R 2/P -4/O<${"11".repeat(32)}>/U<${"22".repeat(32)}>`;

/** The scheme that Adobe's protected ebooks use. */
export const COPY_PROTECTED = "/Filter/EBX_HANDLER/V 4/Length 128";

export function makePdf(pages: PdfPage[], options: Options = {}): Uint8Array<ArrayBuffer> {
  const { labels, scan = false, encrypt, padding = 0, size: [width, height] = [612, 792] } = options;
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);

  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const labelled = Object.entries(labels ?? {}).map(([index, label]) => `${index} ${label}`);
  add(`<</Type/Catalog/Pages 2 0 R${labels ? `/PageLabels<</Nums[${labelled.join(" ")}]>>` : ""}>>`);
  add(`<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`);
  add("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  add(stream("\u00c0", "/Type/XObject/Subtype/Image/Width 1/Height 1/BitsPerComponent 8/ColorSpace/DeviceGray"));
  for (const [i, page] of pages.entries()) {
    const picture = scan ? `q ${width} 0 0 ${height} 0 0 cm /Im Do Q\n` : "";
    const text = page.map(({ text, x, y }) => {
      const escaped = text.replace(/[\\()]/g, "\\$&");
      return `BT ${scan ? "3 Tr " : ""}/F 10 Tf ${x} ${height - y} Td (${escaped}) Tj ET`;
    });
    const resources = "/Resources<</Font<</F 3 0 R>>/XObject<</Im 4 0 R>>>>";
    add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]${resources}/Contents ${6 + i * 2} 0 R>>`);
    add(stream(picture + text.join("\n")));
  }
  if (padding > 0) add(stream("0".repeat(padding)));
  if (encrypt) add(`<<${encrypt}>>`);

  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const protection = encrypt ? `/Encrypt ${objects.length} 0 R/ID[<00><00>]` : "";
  const end = `trailer\n<</Size ${objects.length + 1}/Root 1 0 R${protection}>>`;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}${end}\nstartxref\n${file.length}\n%%EOF\n`;
  // Every character is one byte, so the offsets above are right.
  return new Uint8Array(Buffer.from(file, "latin1"));
}

function stream(content: string, about = "") {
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
