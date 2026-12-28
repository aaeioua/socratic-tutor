"use node";

/**
 * Makes what the app keeps of an EPUB: the pieces that the model gets, and the book's own pages to read, each a small
 * file like the saved copy of a web page, with its pictures inside and its links leading to pieces.
 */
import { latexOf, latexOfPicture } from "./bookMaths";
import { fullAddress, sectionsOf } from "./copyBlocks";
import type { Listed } from "./copyBlocks";
import { copyMarkdown } from "./copyMarkdown";
import { sure } from "./checks";
import { nameOf } from "./dom";
import { addressOf, openEpub, pageOf, placeIn } from "./epubFile";
import type { Epub } from "./epubFile";
import { MOST_BOOK_PAGES, MOST_PIECES } from "./kinds";
import { piecesFrom } from "./pieces";
import type { Piece } from "./pieces";
import { HEADINGS } from "./savedCopy";
import { TOO_LARGE, Unreadable } from "./unreadable";

/** An entry of the list of contents, with its place in the list and the piece that it begins in. */
type Entry = Listed & { n: number; piece: number };

/** One of the book's pages, or a part of a very long one: its pieces from the first to the last, and what is listed in it. */
export type BookPage = { first: number; last: number; outline: Entry[]; html: () => string };

export type Book = { title?: string; pieces: Piece[]; pages: BookPage[] };

// Of all pictures together, each counted wherever it is shown. A page's file holds all that are on it.
const MOST_SHOWN_BYTES = 300_000_000;
// What an address can lead to. An empty mark stands for what comes after it.
const IN_A_LINE = new Set("a abbr b cite code em i img math q s small span strong sub sup u var".split(" "));

export function bookOf(bytes: Uint8Array): Book {
  const epub = openEpub(bytes);
  const anchors = anchorsIn(epub);
  const listed = new Map<string, Listed>();
  for (const { path, id, ...entry } of epub.listed) listed.set(sure(anchors.get(keyOf({ path, id }))), entry);

  const pieces: Piece[] = [];
  const parts: { first: number; last: number; html: string }[] = [];
  // Where each place and each page begins. One that was left out has nothing to read.
  const starts = new Map<string, number>();
  const room = { shown: MOST_SHOWN_BYTES };
  for (const [path, text] of epub.pages) {
    const before = pieces.length;
    starts.set(path, before + 1);
    const sections = sectionsIn(path, text, { epub, anchors, listed });
    for (const [i, section] of sections.entries()) {
      const n = before + i + 1;
      section.setAttribute("data-piece", String(n));
      for (const element of section.querySelectorAll("[data-anchor]")) {
        for (const anchor of sure(element.getAttribute("data-anchor")).split(" ")) starts.set(anchor, n);
      }
      for (const image of section.querySelectorAll("img")) room.shown -= pictureAt(epub, image.getAttribute("src"))?.bytes.length ?? 0;
      if (room.shown < 0) throw new Unreadable(TOO_LARGE);
    }
    pieces.push(...piecesFrom(sections.map((section) => copyMarkdown(section))));
    for (let i = 0; i < sections.length; i += MOST_PIECES) {
      const some = sections.slice(i, i + MOST_PIECES);
      parts.push({ first: before + i + 1, last: before + i + some.length, html: some.map(({ outerHTML }) => outerHTML).join("\n") });
    }
  }

  if (parts.length > MOST_BOOK_PAGES) throw new Unreadable(TOO_LARGE);

  const startOf = (place: Place) => Math.min(starts.get(anchors.get(keyOf(place)) ?? "") ?? sure(starts.get(place.path)), pieces.length);
  const outline = epub.listed.map(({ path, id, ...entry }, n) => ({ ...entry, n, piece: startOf({ path, id }) }));
  const lang = /^[\w-]+$/.test(epub.language ?? "") ? epub.language : "";
  const pages = parts.map(({ first, last, html }) => ({
    first,
    last,
    outline: outline.filter(({ piece }) => first <= piece && piece <= last),
    html: () => `<!doctype html>\n<html lang="${lang}"><body>${completed(html, { epub, starts, anchors, startOf })}</body></html>`,
  }));
  return { title: epub.title, pieces, pages };
}

type Place = { path: string; id?: string };

function keyOf({ path, id }: Place) {
  return id === undefined ? path : `${path}#${id}`;
}

/** Numbers every place in the book that a link or the list of contents leads to. */
function anchorsIn({ pages, listed }: Epub) {
  const anchors = new Map<string, string>();
  const add = (place?: Place) => {
    if (!place || !pages.has(place.path)) return;
    const key = keyOf(place);
    if (!anchors.has(key)) anchors.set(key, String(anchors.size + 1));
  };
  for (const { path, id } of listed) add({ path, id });
  for (const [path, text] of pages) {
    for (const [, , address = ""] of text.matchAll(/\shref\s*=\s*(["'])([^"'<>#]*#[^"'<>]*)\1/g)) add(placeIn(address.replaceAll("&amp;", "&"), path));
  }
  return anchors;
}

type Known = { epub: Epub; anchors: Map<string, string>; listed: Map<string, Listed> };

/** One of the book's pages in pieces, with its pictures and links still by their addresses in the book. */
function sectionsIn(path: string, text: string, { epub, anchors, listed }: Known) {
  const drawings: string[] = [];
  const document = pageOf(text, drawings);
  const { body } = document;
  for (const element of body.querySelectorAll(String.raw`[epub\:type~="pagebreak"], [role="doc-pagebreak"], [hidden]`)) {
    // It may be what an address leads to.
    if (element.hasAttribute("hidden")) element.remove();
    else element.replaceChildren();
  }
  setAnchors(body, path, anchors);

  // Those that can be shown stand for themselves until the page is written.
  const pictures = new Map<string, string>();
  for (const image of body.querySelectorAll("img")) {
    const drawing = drawings[Number(image.getAttribute("data-drawing") ?? Number.NaN)];
    if (drawing !== undefined) image.setAttribute("src", `data:image/svg+xml;base64,${Buffer.from(drawing).toString("base64")}`);
    const formula = latexOfPicture(image);
    if (formula) {
      const math = document.createElement("math");
      math.setAttribute("data-latex", formula.latex);
      if (formula.isDisplay) math.setAttribute("display", "block");
      math.textContent = formula.latex;
      image.replaceWith(math);
      continue;
    }
    // Without a description, the LaTeX is still better than nothing.
    const written = image.getAttribute("data-tex")?.trim();
    if (written && !image.getAttribute("alt")?.trim()) image.setAttribute("alt", written);
    const src = image.getAttribute("src") ?? "";
    if (drawing !== undefined) pictures.set(src, src);
    else {
      const address = addressIn(src, path);
      if (address && pictureAt(epub, address)) {
        image.setAttribute("src", address);
        pictures.set(address, address);
      }
    }
  }
  for (const math of body.querySelectorAll("math:not([data-latex])")) math.setAttribute("data-latex", latexOf(math));

  return sectionsOf(body, {
    base: addressOf(path),
    pictures,
    book: {
      listed,
      linkTo: (address) => {
        const place = placeIn(address, path);
        if (!place) return { href: fullAddress(address, addressOf(path)) };
        if (address === "" || !epub.pages.has(place.path)) return {};
        return { "data-to": addressOf(place.path) + (place.id === undefined ? "" : `#${encodeURIComponent(place.id)}`) };
      },
    },
  });
}

function addressIn(address: string, from: string) {
  const place = placeIn(address, from);
  return place && addressOf(place.path);
}

function pictureAt({ pictures }: Epub, address: string | null) {
  const place = address === null ? undefined : placeIn(address, "");
  return place && pictures.get(place.path);
}

/** Notes at each place that something leads to which one it is. */
function setAnchors(body: Element, path: string, anchors: Map<string, string>) {
  for (const element of body.querySelectorAll("[data-anchor], [data-to]")) {
    element.removeAttribute("data-anchor");
    element.removeAttribute("data-to");
  }
  const found = new Map<Element, string[]>();
  const add = (element: Element, anchor?: string) => {
    if (anchor === undefined) return;
    const own = found.get(element);
    if (own) own.push(anchor);
    else found.set(element, [anchor]);
  };
  const blockAt = blocksIn(body);
  add(body, anchors.get(path));
  for (const element of [body, ...body.querySelectorAll("[id], a[name]")]) {
    for (const id of new Set([element.getAttribute("id"), nameOf(element) === "a" ? element.getAttribute("name") : null])) {
      const anchor = id ? anchors.get(keyOf({ path, id })) : undefined;
      if (anchor !== undefined) add(blockAt(element), anchor);
    }
  }
  for (const [element, own] of found) element.setAttribute("data-anchor", own.join(" "));
}

/** Gives the paragraph or the like that an element stands in, or that comes after it if there is nothing in it. */
function blocksIn(body: Element) {
  const filled = new Set<Element>();
  for (const element of body.querySelectorAll("*")) {
    const isFilled = /^(?:img|math)$/.test(nameOf(element)) || [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());
    for (let at: Element | null = isFilled ? element : null; at && at !== body && !filled.has(at); at = at.parentElement) filled.add(at);
  }
  const next = (at: Element) => {
    const above = at.parentElement;
    if (!filled.has(at) && at.nextElementSibling && above && !isLine(above)) return at.nextElementSibling;
    return !filled.has(at) || IN_A_LINE.has(nameOf(at)) ? above : null;
  };
  // Many may lead to the same one, over all that is between them.
  const known = new Map<Element, Element>();
  return (element: Element) => {
    const passed: Element[] = [];
    let at = element;
    while (at !== body) {
      const further = known.get(at) ?? next(at);
      if (!further || further === at) break;
      passed.push(at);
      at = further;
    }
    for (const one of [...passed, at]) known.set(one, at);
    return at;
  };
}

/** Whether an element holds a line of text, and not blocks. */
function isLine(element: Element) {
  return /^(?:p|dt|pre)$/.test(nameOf(element)) || HEADINGS.includes(nameOf(element)) || IN_A_LINE.has(nameOf(element));
}

type Done = { epub: Epub; starts: Map<string, number>; anchors: Map<string, string>; startOf: (place: Place) => number };

/** The page with its pictures in it, and each link with where it leads. In text, there is no < that could be taken for these. */
function completed(html: string, { epub, starts, anchors, startOf }: Done) {
  return html
    .replaceAll(/(<img(?:\s[\w-]+="[^"]*")*?\ssrc=")(https:[^"]*)"/g, (whole, start: string, address: string) => {
      const picture = pictureAt(epub, address);
      return picture ? `${start}data:${picture.type};base64,${Buffer.from(picture.bytes).toString("base64")}"` : whole;
    })
    .replaceAll(/(<a(?:\s[\w-]+="[^"]*")*?\sdata-to=")([^"]*)"/g, (_, start: string, address: string) => {
      const place = sure(placeIn(address.replaceAll("&amp;", "&"), ""));
      const anchor = anchors.get(keyOf(place));
      return `${start}${startOf(place)}${anchor !== undefined && starts.has(anchor) ? ` ${anchor}` : ""}"`;
    });
}
