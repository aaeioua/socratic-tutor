"use node";

/** Cleans the HTML of an article down to the few elements of savedCopy.ts, and cuts it into the numbered pieces of a saved copy. */
import katex from "katex";
import { copyMarkdown } from "./copyMarkdown";
import { isElement, nameOf } from "./dom";
import { plainTitle } from "./headings";
import { cutUp, grouped, LENGTH } from "./pieces";
import { HEADINGS, HOLDERS, INLINE, INSIDE, MATHS, MATHS_ATTRIBUTES, pictureOf, webUrl } from "./savedCopy";

/** Of these, not even the text in them is kept. */
const DROPPED = new Set(
  ("applet area audio base button canvas datalist embed frame frameset head iframe input link map meta noembed noframes " +
    "noscript object optgroup option param progress script select source style svg template textarea title track video").split(" "),
);
const HOLDS = new Set(HOLDERS);
const IS_HEADING = new Set(HEADINGS);
const IS_INLINE = new Set(INLINE);
const IS_MATHS = new Set(MATHS);
const BLOCKS = new Set([...HOLDERS, ...HEADINGS, ...Object.keys(INSIDE), "hr", "p", "pre"]);
/** Elements that a page puts around others, and that end a line of text. Any other that isn't known is taken for a part of the line. */
const AROUND = new Set(
  "address article aside body center details dialog div fieldset footer form header hgroup html legend main menu nav search section summary".split(" "),
);
/** The parts of a formula that hold its letters and signs. */
const TOKENS = new Set(["mi", "mn", "mo", "ms", "mtext"]);
const NUMBER = /^\d{1,4}$/;

/** Where the pictures of an article are, and what is to be shown for each: an address with the picture in it, or nothing. */
export type Pictures = Map<string, string | undefined>;

/** An entry of a book's own list of contents. */
export type Listed = { level: number; title: string };

type Options = {
  /** What the addresses in it start from. */
  base: string;
  pictures: Pictures;
  /** Of a page from a book. Each place in it that something leads to has its number in `data-anchor`. */
  book?: {
    /** What a link has as its `href`, or as `data-to` if it leads to a place in the book. Without either, only its words are kept. */
    linkTo: (address: string) => { href?: string; "data-to"?: string };
    /** What the list of contents has for some places, by their numbers. A piece begins there, as at a heading. */
    listed: Map<string, Listed>;
  };
};

/** The full address of a link or picture, if it is one on the web. */
export function fullAddress(address: string | null, base: string) {
  return address ? webUrl(address, base)?.href : undefined;
}

/** The article as the sections of a saved copy, one for each piece. There are none if nothing is left of it. */
export function sectionsOf(article: Element, options: Options): Element[] {
  const document = article.ownerDocument;
  const { book } = options;
  const all = asBlocks(cleanedIn(article, options), document);
  if (book) passAnchors(article, all);
  const blocks = all
    .flatMap(divided)
    .map((element) => {
      const listed = anchorsOf(element).flatMap((anchor) => book?.listed.get(anchor) ?? []);
      const depth = IS_HEADING.has(nameOf(element)) ? Number(nameOf(element).slice(1)) : undefined;
      const levels = [depth, ...listed.map(({ level }) => level)].filter((level) => level !== undefined);
      return {
        element,
        text: copyMarkdown(element),
        level: levels.length > 0 ? Math.min(...levels) : undefined,
        depth,
        title: listed.at(-1)?.title,
      };
    })
    .filter(({ text }) => text !== "");
  return grouped(blocks).map((some, i) => {
    const section = document.createElement("section");
    section.setAttribute("data-piece", String(i + 1));
    for (const { element, depth, title, text } of some) {
      const shown = title ?? (depth === undefined ? undefined : plainTitle(text.slice(depth + 1)));
      if (shown !== undefined) element.setAttribute("data-title", shown);
      section.append(element);
    }
    return section;
  });
}

/** The numbers of the places in a book that an element stands for. */
function anchorsOf(element: Element) {
  return (element.getAttribute("data-anchor") ?? "").split(" ").filter(Boolean);
}

/** Gives the first of the elements that are kept of another one its places. */
function passAnchors(from: Element, kept: Node[]) {
  const anchors = anchorsOf(from);
  const first = kept.find(isElement);
  if (first && anchors.length > 0) first.setAttribute("data-anchor", [...new Set([...anchors, ...anchorsOf(first)])].join(" "));
}

function isBlock(node: Node) {
  return BLOCKS.has(nameOf(node));
}

function isBlank(node: Node) {
  return node.nodeType === 3 && (node.textContent ?? "").trim() === "";
}

function cleanedIn(parent: Element, options: Options): Node[] {
  return [...parent.childNodes].flatMap((node) => cleaned(node, options));
}

/** What is kept of a node: itself with less in it, or what is in it, or nothing. */
function cleaned(node: Node, options: Options): Node[] {
  const kept = keptOf(node, options);
  if (options.book && isElement(node)) passAnchors(node, kept);
  return kept;
}

function keptOf(node: Node, options: Options): Node[] {
  const document = node.ownerDocument;
  if (!document) return [];
  if (node.nodeType === 3) return [document.createTextNode(withoutJoiners(node.textContent ?? ""))];
  if (!isElement(node)) return [];
  const name = nameOf(node);
  if (name === "svg") return drawing(node);
  if (DROPPED.has(name)) return [];
  if (name === "math") return formula(node);
  if (name === "img") return picture(node, options);

  const make = (children: Node[], attributes: Record<string, string | undefined> = {}) => {
    const made = document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) if (value !== undefined) made.setAttribute(key, value);
    made.append(...children);
    return [made];
  };
  if (name === "br" || name === "hr") return make([]);
  // The spaces and line ends in it count.
  if (name === "pre") return make([document.createTextNode(textWithLines(node).replaceAll(/^\n+|\s+$/g, ""))]);

  const children = cleanedIn(node, options);
  const hasBlocks = children.some(isBlock);
  const allowed = INSIDE[name];
  if (allowed) return structure(name, node, children, make);
  if (IS_HEADING.has(name)) return make(children.flatMap((child) => (isBlock(child) ? [...child.childNodes] : [child])));
  if (HOLDS.has(name)) {
    const spans = { colspan: numberIn(node, "colspan"), rowspan: numberIn(node, "rowspan") };
    return make(hasBlocks ? asBlocks(children, document) : children, name === "td" || name === "th" ? spans : {});
  }
  if (name === "p") return hasBlocks ? asBlocks(children, document) : make(children);
  if (AROUND.has(name)) return asBlocks(children, document);
  // A link or a word in bold can't have a paragraph in it.
  if (!IS_INLINE.has(name) || hasBlocks) return children;
  if (name !== "a") return make(children);
  if (options.book) {
    const leads = options.book.linkTo(node.getAttribute("href") ?? "");
    return leads.href || leads["data-to"] ? make(children, leads) : children;
  }
  // The way back from a footnote.
  if (isInPage(node) && /^[^\p{L}\p{N}[\]*†‡]*$/u.test(node.textContent ?? "")) return [];
  const href = isInPage(node) ? undefined : fullAddress(node.getAttribute("href"), options.base);
  return href === undefined ? children : make(children, { href });
}

/** Without the signs that only keep a line from ending there, and the space that Defuddle puts between one and a formula. */
function withoutJoiners(text: string) {
  return text.replace(/^\s*\u2060/, "").replaceAll(/\u2060\s*$|[\u200B\u2060\uFEFF\u00AD]/g, "");
}

/** Lists and tables, in which only some elements can stand. */
function structure(
  name: string,
  node: Element,
  children: Node[],
  make: (children: Node[], attributes?: Record<string, string | undefined>) => Element[],
): Node[] {
  const document = node.ownerDocument;
  const allowed = INSIDE[name] ?? [];
  if (name === "table") {
    const rows = descendants(children, "tr");
    // Such a table only says where things stand on the page.
    if (rows.every((row) => row.childNodes.length < 2) || descendants(children, "table").length > 0) {
      return asBlocks(descendants(children, "td", "th").flatMap((cell) => [...cell.childNodes, document.createElement("hr")]), document).filter(
        (block) => nameOf(block) !== "hr",
      );
    }
  }
  const isList = name === "ul" || name === "ol";
  const kept = children.flatMap((child) => {
    if (allowed.includes(nameOf(child))) return [child];
    if (!isList || isBlank(child) || !(isBlock(child) || child.textContent?.trim())) return [];
    const item = document.createElement("li");
    item.append(child);
    return [item];
  });
  // As the Markdown has them, wherever they stand on the page.
  if (name === "table") kept.sort((a, b) => Number(nameOf(b) === "caption") - Number(nameOf(a) === "caption"));
  return kept.length === 0 ? [] : make(kept, name === "ol" ? { start: numberIn(node, "start") } : {});
}

/** The outermost elements with one of these names, among some nodes or inside them. */
function descendants(nodes: Iterable<Node>, ...names: string[]): Element[] {
  return [...nodes].flatMap((node) => {
    if (!isElement(node)) return [];
    return names.includes(nameOf(node)) ? [node] : descendants(node.childNodes, ...names);
  });
}

function numberIn(element: Element, attribute: string) {
  const value = element.getAttribute(attribute) ?? "";
  return NUMBER.test(value) ? value : undefined;
}

function isInPage(link: Element) {
  return (link.getAttribute("href") ?? "").startsWith("#");
}

/** Puts each line of text that stands beside blocks into a paragraph. */
function asBlocks(nodes: Node[], document: Document): Element[] {
  const blocks: Element[] = [];
  let line: Node[] = [];
  const end = () => {
    if (line.some((node) => !isBlank(node) && nameOf(node) !== "br")) {
      const paragraph = document.createElement("p");
      paragraph.append(...line);
      blocks.push(paragraph);
    }
    line = [];
  };
  for (const node of nodes) {
    if (isElement(node) && isBlock(node)) {
      end();
      blocks.push(node);
    } else line.push(node);
  }
  end();
  return blocks;
}

/** The text of code, in which each line may be an element. */
function textWithLines(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  const name = nameOf(node);
  if (name === "br") return "\n";
  if (DROPPED.has(name)) return "";
  const text = [...node.childNodes].map(textWithLines).join("");
  return (AROUND.has(name) || name === "p" || name === "li") && !text.endsWith("\n") ? `${text}\n` : text;
}

function picture(image: Element, { base, pictures }: Options): Node[] {
  const document = image.ownerDocument;
  const alt = image.getAttribute("alt")?.replaceAll(/\s+/g, " ").trim() ?? "";
  const shown = pictures.get(pictureAddress(image, base) ?? "");
  if (shown === undefined) return [document.createTextNode(` ${pictureOf(alt)} `)];
  const made = document.createElement("img");
  made.setAttribute("src", shown);
  made.setAttribute("alt", alt);
  for (const side of ["width", "height"]) {
    const size = numberIn(image, side);
    if (size) made.setAttribute(side, size);
  }
  return [made];
}

/** What a drawing in the page itself is said to show. It isn't kept, since its look comes from the page's styles. One without a name is mostly an icon. */
function drawing(svg: Element): Node[] {
  const name = svg.getAttribute("aria-label") ?? [...svg.children].find((child) => nameOf(child) === "title")?.textContent ?? "";
  if (svg.getAttribute("aria-hidden") === "true" || (name.trim() === "" && !svg.closest("figure"))) return [];
  return [svg.ownerDocument.createTextNode(` ${pictureOf(name)} `)];
}

/** Where a picture is, also one that comes inside the page. */
export function pictureAddress(image: Element, base: string) {
  // Of several sizes, the last is mostly the largest.
  const address = image.getAttribute("src") ?? image.getAttribute("srcset")?.trim().split(/,\s+/).at(-1)?.split(/\s/)[0] ?? null;
  return address?.startsWith("data:image/") ? address : fullAddress(address, base);
}

/** A formula with its LaTeX, which the model gets. One that a page has only as LaTeX is set from that. */
function formula(math: Element): Node[] {
  const document = math.ownerDocument;
  const latex = tidyLatex(math.getAttribute("data-latex") || math.getAttribute("alttext") || (math.textContent ?? ""));
  if (latex === "") return [];
  const isDisplay = math.getAttribute("display") === "block";
  const made = math.children.length > 0 ? cleanedMaths(math) : (fromLatex(latex, isDisplay, document) ?? asWritten(latex, document));
  made.setAttribute("data-latex", latex);
  if (isDisplay) made.setAttribute("display", "block");
  else made.removeAttribute("display");
  return [made];
}

/** LaTeX on one line, without its remarks. */
export function tidyLatex(latex: string) {
  return (
    latex
      // The rest of its line is a remark, and there are no lines after this.
      .replaceAll(/(?<!\\)%.*$/gm, "")
      // Between them, words in a formula go back to maths. The Markdown would end there.
      .replaceAll(/(?<!\\)\$/g, "")
      // KaTeX, which sets this here and in what the tutor quotes, doesn't know it.
      .replaceAll(/\\mbox(?![a-zA-Z])/g, String.raw`\text`)
      .replaceAll(/\s+/g, " ")
      .trim()
  );
}

function fromLatex(latex: string, displayMode: boolean, document: Document) {
  try {
    const holder = document.createElement("div");
    holder.innerHTML = katex.renderToString(latex, { output: "mathml", displayMode, strict: "ignore", maxSize: 20 });
    const math = descendants([holder], "math")[0];
    return math && cleanedMaths(math);
  } catch (error) {
    if (error instanceof katex.ParseError) return undefined;
    throw error;
  }
}

/** A formula that KaTeX can't set, for example with a command of the page's own. The Learner sees its LaTeX. */
function asWritten(latex: string, document: Document) {
  const [math, text] = [document.createElement("math"), document.createElement("mtext")];
  text.textContent = latex;
  math.append(text);
  return math;
}

/** Keeps only the elements that say how a formula looks, without the LaTeX that some have beside them. */
function cleanedMaths(element: Element): Element {
  const document = element.ownerDocument;
  const children = [...element.childNodes].flatMap((child): Node[] => {
    if (child.nodeType === 3) return [document.createTextNode(child.textContent ?? "")];
    return isElement(child) && IS_MATHS.has(nameOf(child)) ? [cleanedMaths(child)] : [];
  });
  // Browsers draw nothing of a sign or a name with elements in it, as KaTeX writes some limits.
  const isGroup = TOKENS.has(nameOf(element)) && children.some(isElement);
  const made = document.createElement(isGroup ? "mrow" : nameOf(element));
  for (const name of isGroup ? [] : MATHS_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value !== null) made.setAttribute(name, value);
  }
  for (const child of children) {
    if (!isGroup || isElement(child)) made.append(child);
    else if (!isBlank(child)) {
      const text = document.createElement("mtext");
      text.append(child);
      made.append(text);
    }
  }
  return made;
}

/** Cuts a block that is much longer than a piece, such as a list or a table, into several of the same kind. */
function divided(block: Element): Element[] {
  // Better a longer piece than one more cut.
  if (copyMarkdown(block).length <= 1.5 * LENGTH || nameOf(block) === "math" || nameOf(block) === "img") return [block];
  const document = block.ownerDocument;
  // Each with what it is a part of.
  const parts = [...block.childNodes].flatMap((child): Part[] => {
    if (isElement(child)) return divided(child).map((node) => ({ node, of: child }));
    const texts = nameOf(block) === "pre" ? linesOf(child.textContent ?? "") : cutUp(child.textContent ?? "");
    return texts.map((text) => ({ node: document.createTextNode(text), of: child }));
  });
  const groups: Part[][] = [];
  let length = 0;
  for (const part of parts) {
    const own = isElement(part.node) ? copyMarkdown(part.node).length : (part.node.textContent ?? "").length;
    const last = groups.at(-1);
    if (last && length + own <= LENGTH) {
      last.push(part);
      length += own;
    } else {
      groups.push([part]);
      length = own;
    }
  }
  // Every part of a table has the names of its columns.
  const names = nameOf(block) === "table" ? parts.find(({ node }) => nameOf(node) === "thead")?.node : undefined;
  const entries = [...block.childNodes].filter((child) => nameOf(child) === "li");
  return groups.flatMap((some, i) => {
    if (some.length === 1 && some[0]?.node === names) return [];
    const made = document.createElement(nameOf(block));
    if (i === 0) passAnchors(block, [made]);
    for (const attribute of ["href", "data-to", "colspan", "rowspan"]) {
      const value = block.getAttribute(attribute);
      if (value !== null) made.setAttribute(attribute, value);
    }
    if (nameOf(block) === "ol") {
      // An entry that goes on from the part before has its number again.
      const first = entries.findIndex((entry) => some.some(({ of }) => of === entry));
      made.setAttribute("start", String(Number(block.getAttribute("start") ?? 1) + first));
    }
    if (names && !some.some(({ node }) => node === names)) made.append(names.cloneNode(true));
    for (const [i, { node, of }] of some.entries()) {
      // Two parts of one entry are one again.
      if (nameOf(node) === "li" && some[i - 1]?.of === of) made.lastElementChild?.append(...node.childNodes);
      else made.append(node);
    }
    return [made];
  });
}

type Part = { node: Node; of: Node };

/** Whole lines of code, as many at once as fit into a piece. */
function linesOf(code: string) {
  const parts: string[] = [];
  for (const line of code.split("\n").flatMap(cutUp)) {
    const last = parts.at(-1);
    if (last === undefined || last.length + line.length > LENGTH) parts.push(line);
    else parts[parts.length - 1] = `${last}\n${line}`;
  }
  return parts;
}
