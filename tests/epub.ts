// Small EPUBs made for the tests.
import { strToU8, zipSync } from "fflate";
import type { Zippable } from "fflate";

/** A red square of 1 by 1. */
export const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"),
  (sign) => sign.charCodeAt(0),
);

export type EpubParts = {
  title?: string;
  /** What is in the body of each page, by its name. They are read in this order. */
  pages: Record<string, string>;
  /** The entries of the list of contents: a title with where it leads, and those inside it. Without it, there is no list. */
  contents?: Listed[];
  /** An EPUB 2 has its list of contents in another file. */
  version?: 2 | 3;
  /** Other files by their full names, or in place of the ones above. */
  files?: Record<string, string | Uint8Array>;
};
export type Listed = [title: string, address: string, inside?: Listed[]];

export function makeEpub({ title = "A First Book of Groups", pages, contents, version = 3, files = {} }: EpubParts) {
  const names = Object.keys(pages);
  const nav = (entries: Listed[]): string =>
    `<ol>${entries.map(([name, address, inside]) => `<li><a href="${address}">${name}</a>${inside ? nav(inside) : ""}</li>`).join("")}</ol>`;
  const ncx = (entries: Listed[]): string =>
    entries.map(([name, address, inside = []]) => `<navPoint><navLabel><text>${name}</text></navLabel><content src="${address}"/>${ncx(inside)}</navPoint>`).join("");
  const pictures = Object.keys(files).filter((name) => /\.(?:png|svg)$/.test(name));
  const items = [
    ...names.map((name, i) => `<item id="p${i}" href="${name}" media-type="application/xhtml+xml"/>`),
    ...pictures.map((name, i) => `<item id="i${i}" href="${name.replace("OPS/", "")}" media-type="image/${name.endsWith("svg") ? "svg+xml" : "png"}"/>`),
    contents && version === 3 ? '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>' : "",
    contents && version === 2 ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : "",
  ];
  const all: Record<string, string | Uint8Array> = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    "OPS/book.opf": `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${version}.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:language>en</dc:language></metadata>
      <manifest>${items.join("")}</manifest><spine>${names.map((_, i) => `<itemref idref="p${i}"/>`).join("")}</spine></package>`,
    ...Object.fromEntries(names.map((name) => [`OPS/${name}`, pageWith(pages[name]!)])),
    ...(contents && version === 3 && { "OPS/nav.xhtml": pageWith(`<nav epub:type="toc"><h1>Contents</h1>${nav(contents)}</nav>`) }),
    ...(contents && version === 2 && { "OPS/toc.ncx": `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${ncx(contents)}</navMap></ncx>` }),
    ...files,
  };
  const zipped: Zippable = Object.fromEntries(Object.entries(all).map(([name, content]) => [name, typeof content === "string" ? strToU8(content) : content]));
  return new Uint8Array(zipSync(zipped));
}

function pageWith(body: string) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:m="http://www.w3.org/1998/Math/MathML"><head><title/><script src="x.js"/></head><body>${body}</body></html>`;
}
