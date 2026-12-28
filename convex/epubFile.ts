"use node";

/**
 * Opens an EPUB: a ZIP archive with a list of its pages, their order, and a list of contents. Nothing is written to
 * disk. A name in it is only ever looked up among the names in the same archive.
 */
import { unzipSync } from "fflate";
import type { UnzipFileInfo } from "fflate";
import { DOMParser, parseHTML } from "linkedom";
import { sure } from "./checks";
import { nameOf } from "./dom";
import { DAMAGED, TOO_LARGE, Unreadable } from "./unreadable";

const PROTECTED = "This book is copy-protected, so only its seller's own app can open it.";
// A textbook of 1,000 pages with 10,000 formulas has 25 MB of text.
const MOST_TEXT = 60_000_000;
// Of all that is taken out of the file. It is in memory at once.
const MOST_BYTES = 300_000_000;
// In one file. A formula is a dozen of them.
const MOST_ELEMENTS = 300_000;
const MOST_ENTRIES = 5000;
// How deep one entry of the contents can be in others.
const MOST_LEVELS = 20;
const MAX_TITLE_LENGTH = 200;

const CONTAINER = "META-INF/container.xml";
const ENCRYPTION = "META-INF/encryption.xml";
// These only keep a font from being taken out of the book.
const OF_A_FONT = new Set(["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"]);
const PAGE_TYPES = new Set(["application/xhtml+xml", "text/html", "application/x-dtbook+xml"]);
const PICTURE = /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml)$/;

// Addresses in the book are worked out as on a website that can't exist. So none leads out of it unseen.
const SITE = "https://book.invalid/";

/** An entry of the book's own list of contents: where it leads, and how deep it is, from 1. */
export type Listed = { level: number; title: string; path: string; id?: string };

export type Epub = {
  title?: string;
  language?: string;
  /** Its pages in their order, by their names in the archive, as they are written. */
  pages: Map<string, string>;
  /** Its pictures by their names, with what kind each is. */
  pictures: Map<string, { type: string; bytes: Uint8Array }>;
  listed: Listed[];
};

/** Where an address leads, as written in one of the book's files: a file in it with a place there, or else nothing. */
export function placeIn(address: string, from: string): { path: string; id?: string } | undefined {
  const base = addressOf(from);
  if (!URL.canParse(address, base)) return undefined;
  const url = new URL(address, base);
  if (url.origin !== new URL(SITE).origin) return undefined;
  try {
    const id = decodeURIComponent(url.hash.slice(1));
    return { path: decodeURIComponent(url.pathname.slice(1)), ...(id && { id }) };
  } catch {
    // It has a percent sign that means nothing.
    return undefined;
  }
}

/** The address of a file in the book. */
export function addressOf(path: string) {
  return SITE + path.split("/").map(encodeURIComponent).join("/");
}

export function openEpub(bytes: Uint8Array): Epub {
  const room = { bytes: MOST_BYTES };
  const unpackTexts = (isWanted: (name: string) => boolean) => {
    const texts = unpack(bytes, isWanted, { bytes: Math.min(room.bytes, MOST_TEXT) });
    for (const text of texts.values()) room.bytes -= text.length;
    return texts;
  };
  const first = unpackTexts((name) => name === CONTAINER || name === ENCRYPTION || name.endsWith(".opf"));
  if (isProtected(first.get(ENCRYPTION))) throw new Unreadable(PROTECTED);
  const container = first.get(CONTAINER);
  const root = container && named(elementsOf(container), "rootfile")[0]?.getAttribute("full-path");
  const about = root && placeIn(encodeURI(root), "")?.path;
  // Some are named without the ending.
  const written = about && (first.get(about) ?? unpackTexts((name) => name === about).get(about));
  if (!about || !written) throw new Unreadable(DAMAGED);
  const list = elementsOf(written);

  const items = new Map<string, Item>();
  for (const item of named(list, "item")) {
    const place = placeIn(item.getAttribute("href") ?? "", about);
    const properties = (item.getAttribute("properties") ?? "").split(/\s+/);
    const type = (item.getAttribute("media-type") ?? "").trim().toLowerCase().replace("image/jpg", "image/jpeg");
    if (place) items.set(item.getAttribute("id") ?? "", { path: place.path, type, properties });
  }
  const spine = named(list, "itemref").flatMap((one) => items.get(one.getAttribute("idref") ?? "") ?? []);
  const inOrder = new Set(spine.filter(({ type }) => PAGE_TYPES.has(type)).map(({ path }) => path));
  const all = [...items.values()];
  const nav = all.find(({ properties }) => properties.includes("nav"))?.path;
  const ncx = all.find(({ type }) => type === "application/x-dtbncx+xml")?.path;
  const types = new Map(all.filter(({ type }) => PICTURE.test(type)).map(({ path, type }) => [path, type]));

  const texts = unpackTexts((name) => inOrder.has(name) || name === nav || name === ncx);
  const read = (path?: string) => textOf(texts.get(path ?? "") ?? new Uint8Array());
  // Some books list pages that they don't have.
  const pages = new Map([...inOrder].filter((path) => texts.has(path)).map((path) => [path, read(path)]));
  if (pages.size === 0) throw new Unreadable(DAMAGED);

  const pictures: Epub["pictures"] = new Map();
  for (const [path, picture] of unpack(bytes, (name) => types.has(name), room)) pictures.set(path, { type: sure(types.get(path)), bytes: picture });

  const fromNav = nav ? navList(read(nav), nav) : [];
  const listed = fromNav.length === 0 && ncx ? ncxList(read(ncx), ncx) : fromNav;
  return {
    title: titleOf(list),
    language: named(list, "language")[0]?.textContent?.trim(),
    pages,
    pictures,
    // Some entries lead nowhere.
    listed: listed.filter(({ title, path }) => title !== "" && pages.has(path)).slice(0, MOST_ENTRIES),
  };
}

type Item = { path: string; type: string; properties: string[] };

/** Takes some files out of the archive, if they aren't larger together than there is room for. */
function unpack(bytes: Uint8Array, isWanted: (name: string) => boolean, room: { bytes: number }) {
  const filter = ({ name, originalSize }: UnzipFileInfo) => {
    if (!isWanted(name)) return false;
    // It is told before anything is unpacked, and no more than this is.
    room.bytes -= originalSize;
    if (room.bytes < 0) throw new Unreadable(TOO_LARGE);
    return true;
  };
  try {
    return new Map(Object.entries(unzipSync(bytes, { filter })));
  } catch (error) {
    if (error instanceof Unreadable) throw error;
    console.error("An EPUB couldn't be unpacked:", error);
    throw new Unreadable(DAMAGED);
  }
}

function isProtected(encryption?: Uint8Array) {
  if (!encryption) return false;
  return named(elementsOf(encryption), "encrypteddata").some((one) => {
    const method = named([...one.children], "encryptionmethod")[0];
    return !OF_A_FONT.has(method?.getAttribute("Algorithm") ?? "");
  });
}

/** A file's text, in the encoding that it is said to be in. */
function textOf(bytes: Uint8Array) {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const said = /^(?:\u00EF\u00BB\u00BF)?\s*<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)/.exec(start)?.[1];
  const marked = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : undefined;
  try {
    return new TextDecoder(marked ?? said).decode(bytes);
  } catch {
    // No encoding has this name.
    return new TextDecoder().decode(bytes);
  }
}

/** All elements of an XML file. */
function elementsOf(xml: Uint8Array | string): Element[] {
  const text = typeof xml === "string" ? xml : textOf(xml);
  requireFew(text);
  const document: Pick<ParentNode, "querySelectorAll"> = new DOMParser().parseFromString(text.trim(), "text/xml");
  return [...document.querySelectorAll("*")];
}

/** Those with this name, whatever stands before it. */
function named(elements: Element[], name: string) {
  return elements.filter((element) => plainName(element) === name);
}

function plainName(element: Element) {
  return sure(element.tagName.split(":").at(-1)).toLowerCase();
}

function titleOf(list: Element[]) {
  const titles = named(list, "title");
  const isMain = new Set(
    named(list, "meta")
      .filter((meta) => meta.getAttribute("property") === "title-type" && meta.textContent?.trim() === "main")
      .map((meta) => meta.getAttribute("refines")),
  );
  const main = titles.find((title) => isMain.has(`#${title.getAttribute("id")}`)) ?? titles[0];
  return tidy(main?.textContent) || undefined;
}

function tidy(title?: string | null) {
  return (title ?? "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH);
}

/** The list of contents of an EPUB 3, which is a page of its own. */
function navList(text: string, from: string): Listed[] {
  const lists = [...pageOf(text).querySelectorAll("nav")];
  const contents = lists.find((nav) => /\btoc\b/.test(nav.getAttribute("epub:type") ?? "")) ?? lists[0];
  const found: Listed[] = [];
  const walk = (list: Element, level: number) => {
    if (level > MOST_LEVELS) return;
    for (const entry of list.children) {
      const name = [...entry.children].find((child) => nameOf(child) !== "ol");
      const link = name && (nameOf(name) === "a" ? name : name.querySelector("a"));
      // The title of a part may lead nowhere. It begins where the first entry in it does.
      const place = placeIn((link ?? entry.querySelector("a[href]"))?.getAttribute("href") ?? "", from);
      if (name && place) found.push({ level, title: tidy(name.textContent), ...place });
      for (const inner of entry.children) if (nameOf(inner) === "ol") walk(inner, level + 1);
    }
  };
  const list = contents?.querySelector("ol");
  if (list) walk(list, 1);
  return found;
}

/** The list of contents of an EPUB 2. */
function ncxList(text: string, from: string): Listed[] {
  const found: Listed[] = [];
  const walk = (points: Element[], level: number) => {
    if (level > MOST_LEVELS) return;
    for (const point of points) {
      const inside = [...point.children];
      const place = placeIn(named(inside, "content")[0]?.getAttribute("src") ?? "", from);
      if (place) found.push({ level, title: tidy(named(inside, "navlabel")[0]?.textContent), ...place });
      walk(named(inside, "navpoint"), level + 1);
    }
  };
  const map = named(elementsOf(text), "navmap")[0];
  if (map) walk(named([...map.children], "navpoint"), 1);
  return found;
}

const EMPTY = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const NAMESPACE = /\sxmlns:([\w-]+)\s*=\s*["']http:\/\/www\.w3\.org\/(?:1998\/Math\/MathML|2000\/svg|1999\/xhtml)["']/g;
const TAG_NAME = /[a-z][\w:.-]*/iy;
const SHAPES = new Set("path text line rect circle polygon polyline ellipse use".split(" "));

/** A drawing in a page, while it is gone through. */
type Drawing = {
  /** How much of the page there was before it. */
  before: number;
  /** How many drawings in it have begun and not ended, with itself. */
  depth: number;
  root: string;
  written: string[];
  title?: string;
  /** The address of the picture that it holds. */
  held?: string;
  hasShapes: boolean;
};

/**
 * One of the book's pages. They are XML, and this makes what a parser of HTML takes for the same. That wouldn't keep a
 * drawing as it is, so each is put into `drawings` and has a picture in its place, unless it only holds a picture. It
 * goes through the page once, because looking for the end of each thing anew would take forever in a page made for that.
 */
export function pageOf(text: string, drawings: string[] = []): Document {
  requireFew(text);
  const prefixes = new Set([...text.matchAll(NAMESPACE)].map(([, prefix]) => prefix));
  const page: string[] = [];
  let drawing: Drawing | undefined;
  const put = (written: string, inDrawing = written) => {
    page.push(written);
    drawing?.written.push(inDrawing);
  };

  for (let at = 0; at < text.length; ) {
    const open = text.indexOf("<", at);
    const words = text.slice(at, open === -1 ? text.length : open);
    if (words) put(words);
    // Only the first title in a drawing is about all of it.
    if (drawing?.title === "") drawing.title = words;
    if (open === -1) break;

    if (text.startsWith("<!--", open)) at = after(text, "-->", open + 4);
    else if (text.startsWith("<![CDATA[", open)) {
      at = after(text, "]]>", open);
      put(text.slice(open + 9, at).replace(/\]\]>$/, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;"));
    } else if (text.startsWith("<?", open)) at = after(text, "?>", open);
    else if (text.startsWith("<!", open)) at = endOfTag(text, open, true);
    else {
      const isEnd = text[open + 1] === "/";
      TAG_NAME.lastIndex = open + (isEnd ? 2 : 1);
      const written = TAG_NAME.exec(text)?.[0];
      if (written === undefined) {
        put("&lt;");
        at = open + 1;
        continue;
      }
      at = endOfTag(text, open);
      const colon = written.indexOf(":");
      const name = prefixes.has(written.slice(0, colon)) ? written.slice(colon + 1) : written;
      const tag = `<${isEnd ? "/" : ""}${name}${text.slice(open + (isEnd ? 2 : 1) + written.length, at)}`;
      const isClosed = !isEnd && tag.endsWith("/>");
      if (name === "svg" && !drawing) {
        // One with nothing in it shows nothing.
        if (isClosed || isEnd) continue;
        drawing = { before: page.length, depth: 0, root: tag, written: [], hasShapes: false };
      }
      put(isClosed && !EMPTY.has(name.toLowerCase()) ? `${tag.slice(0, -2)}></${name}>` : tag, tag);
      if (!drawing) continue;
      if (name === "title" && !isEnd && !isClosed) drawing.title ??= "";
      if (name === "image") drawing.held ??= attributeIn(tag, "(?:xlink:)?href");
      if (SHAPES.has(name)) drawing.hasShapes = true;
      if (name === "svg" && !isClosed) drawing.depth += isEnd ? -1 : 1;
      if (drawing.depth > 0) continue;
      page.length = drawing.before;
      page.push(pictureFor(drawing, drawings));
      drawing = undefined;
    }
  }
  return parseHTML(page.join("")).document;
}

function requireFew(text: string) {
  let count = 0;
  for (const _ of text.matchAll(/<(?!\/)/g)) if (++count > MOST_ELEMENTS) throw new Unreadable(TOO_LARGE);
}

/** Where something ends, or the end of the text if it doesn't. */
function after(text: string, end: string, from: number) {
  const at = text.indexOf(end, from);
  return at === -1 ? text.length : at + end.length;
}

/** Where a tag ends, or a document type, which may have others in brackets. */
function endOfTag(text: string, from: number, mayHaveMore = false) {
  let depth = 0;
  for (let at = from + 1; at < text.length; at++) {
    const sign = text[at];
    if (sign === '"' || sign === "'") at = after(text, sign, at + 1) - 1;
    else if (mayHaveMore && sign === "[") depth++;
    else if (mayHaveMore && sign === "]") depth--;
    else if (sign === ">" && depth <= 0) return at + 1;
  }
  return text.length;
}

function attributeIn(tag: string, name: string) {
  const [, double, single] = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag) ?? [];
  return double ?? single;
}

function pictureFor({ root, written, title, held, hasShapes }: Drawing, drawings: string[]) {
  const inQuotes = (value: string) => value.replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const alt = inQuotes(attributeIn(root, "aria-label") ?? title ?? "");
  // Covers are mostly put on the page in this way.
  if (held !== undefined && !hasShapes) return `<img src="${inQuotes(held)}" alt="${alt}"/>`;
  const named = (name: string, space: string) => (attributeIn(root, name) === undefined ? ` ${name}="${space}"` : "");
  const spaces = named("xmlns", "http://www.w3.org/2000/svg") + named("xmlns:xlink", "http://www.w3.org/1999/xlink");
  drawings.push(written.join("").replace("<svg", `<svg${spaces}`));
  return `<img data-drawing="${drawings.length - 1}" alt="${alt}"/>`;
}
