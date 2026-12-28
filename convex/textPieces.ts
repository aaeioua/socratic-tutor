"use node";

/**
 * Turns a Markdown or text file into the numbered pieces that stand in for a PDF's pages: clean Markdown, with nothing
 * in it that leads or loads from outside, cut between paragraphs and at headings.
 */
import type { Code, Nodes, Parents, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { sure } from "./checks";
import { sentenceStarts, withoutFormulas } from "./citations";
import { withDollarSigns } from "./dollarSigns";
import { headingsIn, plainTitle } from "./headings";
import type { SourceKind } from "./kinds";

/** A piece of a text, with the heading that it stands under, if there is one. */
export type Piece = { text: string; heading?: string };

// In characters, about as much as a printed page.
const LENGTH = 3500;
// From so many on, a new piece begins at any heading. Shorter ones would tell the tutor too little.
const SHORTEST = 1200;
// Lines of plain text that are all at least this long were broken to fit a window, not to say something.
const WRAPPED_AT = 45;
// Properties at the top of a note, between lines of dashes.
const PROPERTIES = /^\uFEFF?\s*---[ \t]*\n(?=[\w-]+[ \t]*:)[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;

const markdown = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(remarkMath);

export function piecesOf(content: string, kind: SourceKind): Piece[] {
  const written = kind === "text" ? fromPlainText(content) : withFences(content.replace(PROPERTIES, ""));
  let text = withDollarSigns(written);
  let tree = markdown.parse(text);
  // Markdown inside HTML is only seen once the tags around it are gone.
  for (let again = true, i = 0; again && i < 3; i++) {
    again = kind === "markdown" && tree.children.some(({ type }) => type === "html");
    text = cleaned(tree, text, kind);
    tree = markdown.parse(text);
  }
  return packed(blocksOf(tree, text));
}

// What a file means as Markdown.

/** Puts code that is only indented between fences, which tell it from a paragraph also where it is cut. */
function withFences(content: string) {
  if (!/^(?: {4}|\t)/m.test(content)) return content;
  let result = "";
  let at = 0;
  for (const node of markdown.parse(content).children) {
    if (node.type !== "code" || /^ {0,3}(?:```|~~~)/.test(sourceOf(node, content))) continue;
    result += content.slice(at, startOf(node)) + fenced(node);
    at = endOf(node);
  }
  return result + content.slice(at);
}

function fenced({ lang, value }: Code) {
  const fence = "`".repeat(Math.max(3, ...(value.match(/`+/g) ?? []).map(({ length }) => length + 1)));
  return `${fence}${lang ?? ""}\n${value}\n${fence}`;
}

/** Plain text as Markdown that reads the same: its own line breaks and columns stay, and an indented line isn't code. */
function fromPlainText(content: string) {
  const paragraphs = content.replaceAll("\f", "\n\n").split(/\n[ \t]*\n/);
  let inCode = false;
  return paragraphs
    .map((paragraph) => {
      const fences = paragraph.match(/^ {0,3}(?:```|~~~)/gm)?.length ?? 0;
      const isCode = inCode || fences > 0;
      if (fences % 2 === 1) inCode = !inCode;
      if (isCode) return paragraph;
      const lines = paragraph.split("\n").map((line) => line.trimEnd());
      if (isLaidOut(lines)) return ["```", ...lines, "```"].join("\n");
      const isWrapped = lines.slice(0, -1).every((line) => line.length >= WRAPPED_AT);
      return lines.map((line) => line.replace(/^\s{4,}|^\t+/, "   ")).join(isWrapped ? "\n" : "  \n");
    })
    .join("\n\n");
}

/** Whether lines stand in columns, or are a drawing. */
function isLaidOut(lines: string[]) {
  return lines.filter((line) => /\S(?: {3,}|\t+)\S|[│┌└├─]{2}/.test(line)).length >= 2;
}

/** The text of a tree without what the reader can't show or shouldn't, each block by itself. */
function cleaned(tree: Root, text: string, kind: SourceKind) {
  const clean = (node: Nodes, isNested: boolean): string => {
    switch (node.type) {
      case "image":
      case "imageReference":
        return pictureOf(node.alt);
      case "link":
        return inside(node);
      // In plain text these are an entry of a list of sources, and where it is named.
      case "linkReference":
        return kind === "text" ? sourceOf(node, text) : inside(node);
      case "definition":
        return kind === "text" ? `\\${sourceOf(node, text)}` : "";
      case "footnoteReference":
        return `<sup>${node.label ?? node.identifier}</sup>`;
      case "footnoteDefinition":
        return `<sup>${node.label ?? node.identifier}</sup> ${inside(node).replaceAll(/\n[ \t]+/g, "\n")}`;
      case "heading": {
        const title = inside(node).replaceAll(/\s+/g, " ").trim();
        return title === "" ? "" : `${"#".repeat(node.depth)} ${title}`;
      }
      case "code":
        return isNested ? sourceOf(node, text) : fenced(node);
      case "html":
        if (kind === "text") return sourceOf(node, text);
        return isNested ? withoutTags(node.value).replaceAll(/\s*\n\s*/g, " ") : withoutTags(node.value).trim();
      case "text":
        return kind === "text" ? sourceOf(node, text) : withoutWikiLinks(sourceOf(node, text));
      default:
        return "children" in node ? around(node) : sourceOf(node, text);
    }
  };
  /** What stands in a node, from its first child to its last. */
  const inside = (node: Parents) => {
    const [first, last] = [node.children[0], node.children.at(-1)];
    return first && last ? between(node, startOf(first), endOf(last)) : "";
  };
  const around = (node: Parents) => between(node, startOf(node), endOf(node));
  const between = (node: Parents, from: number, to: number) => {
    let result = "";
    let at = from;
    let hidden: string | undefined;
    for (const child of node.children) {
      const [, closing, tag] = child.type === "html" ? (/^<(\/?)(script|style)\b/i.exec(child.value) ?? []) : [];
      if (hidden === undefined) result += text.slice(at, startOf(child)) + (tag && kind === "markdown" ? "" : clean(child, true));
      at = endOf(child);
      if (tag && kind === "markdown") hidden = closing ? undefined : tag;
    }
    return result + text.slice(at, to);
  };
  return tree.children
    .map((node) => clean(node, false))
    .filter((block) => block.trim() !== "")
    .join("\n\n");
}

function startOf(node: Nodes) {
  return sure(sure(node.position).start.offset);
}

function endOf(node: Nodes) {
  return sure(sure(node.position).end.offset);
}

function sourceOf(node: Nodes, text: string) {
  return text.slice(startOf(node), endOf(node));
}

function pictureOf(description?: string | null) {
  const plain = (description ?? "").replaceAll(/[[\]]/g, "").replaceAll(/\s+/g, " ").trim();
  return plain === "" ? "[Picture]" : `[Picture: ${plain}]`;
}

/** Notes from Obsidian and others link to each other as [[Note]] or [[Note|words]], and show pictures as ![[file]]. */
function withoutWikiLinks(text: string) {
  return text
    .replaceAll(/!\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g, (_, name: string) => pictureOf(name))
    .replaceAll(/\[\[(?:[^[\]|]+\|)?([^[\]|]+)\]\]/g, "$1");
}

// Of these, not even what is in them is shown.
const HIDDEN = /<(script|style|template|noscript|iframe|object|svg|head)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const COMMENTS = /<!--[\s\S]*?(?:-->|$)|<![a-z[][\s\S]*?>|<\?[\s\S]*?(?:\?>|$)/gi;
const HEADING_TAG = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
const PICTURE = /<img\b[^>]*>/gi;
const LETTERS = /<(\/?)(sup|sub|u|br)\b[^>]*>/gi;
const CELL = /<\/t[dh]\s*>/gi;
const BLOCK =
  /<\/?(?:address|article|aside|blockquote|body|caption|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|header|hr|html|legend|main|menu|nav|ol|optgroup|option|p|pre|search|section|select|summary|table|tbody|td|tfoot|th|thead|title|tr|ul)\b[^>]*>/gi;
// Not a type such as <T> in a sentence about code.
const OTHER =
  /<\/?(?:a|abbr|area|audio|b|base|bdi|bdo|big|button|canvas|cite|code|col|colgroup|data|datalist|del|dfn|em|embed|font|frame|frameset|i|input|ins|kbd|label|link|map|mark|meta|meter|output|param|picture|progress|q|rp|rt|ruby|s|samp|slot|small|source|span|strike|strong|textarea|time|track|tt|var|video|wbr)\b[^>]*>/gi;

/** HTML as the Markdown that says the same. Only the few tags that raise, lower or underline letters or end a line stay. */
function withoutTags(html: string) {
  return html
    .replaceAll(HIDDEN, "")
    .replaceAll(COMMENTS, "")
    .replaceAll(HEADING_TAG, (_, level: string, title: string) => `\n\n${"#".repeat(Number(level))} ${title.replaceAll(/\s+/g, " ")}\n\n`)
    .replaceAll(PICTURE, (tag) => pictureOf(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)?.slice(1).find(Boolean)))
    .replaceAll(LETTERS, (_, closing: string, name: string) => `<${closing}${name.toLowerCase()}>`)
    .replaceAll(CELL, " ")
    .replaceAll(/<li\b[^>]*>/gi, "\n- ")
    .replaceAll(/<\/li\s*>/gi, "\n")
    .replaceAll(BLOCK, "\n\n")
    .replaceAll(OTHER, "")
    // Indented by its tags, it would become code.
    .replaceAll(/^[ \t]+/gm, "")
    .replaceAll(/\n{3,}/g, "\n\n");
}

// Where a text is cut.

type Block = { text: string; level?: number };

/** The blocks of a text, such as a paragraph, a list or a heading, none of them much longer than a piece. */
function blocksOf(tree: Root, text: string): Block[] {
  return tree.children.flatMap((node): Block[] => {
    const own = sourceOf(node, text);
    if (node.type === "heading") return [{ text: own, level: node.depth }];
    // Better a longer piece than one more cut.
    if (own.length <= 1.5 * LENGTH) return [{ text: own }];
    return partsOf(node, own).map((text) => ({ text }));
  });
}

function partsOf(node: Nodes, text: string): string[] {
  if (node.type === "code") {
    const [open = "", ...lines] = text.split("\n");
    const close = sure(lines.pop());
    return gathered(lines.flatMap(cutUp), "\n").map((some) => [open, some, close].join("\n"));
  }
  if (node.type === "table") {
    const [names = "", line = "", ...rows] = text.split("\n");
    return gathered(rows, "\n").map((some) => [names, line, some].join("\n"));
  }
  if (node.type === "list") {
    const start = startOf(node);
    const starts = node.children.map((item) => startOf(item) - start);
    const items = starts.map((from, i) => text.slice(from, starts[i + 1]).trimEnd());
    return gathered(items.flatMap((item) => (item.length > 1.5 * LENGTH ? cutUp(item) : [item])), "\n");
  }
  return cutUp(text);
}

/** Joins what fits into one piece. */
function gathered(parts: string[], between: string) {
  const groups: string[] = [];
  for (const part of parts) {
    const last = groups.at(-1);
    if (last === undefined || last.length + part.length > LENGTH) groups.push(part);
    else groups[groups.length - 1] = last + between + part;
  }
  return groups;
}

/** Cuts a text without blocks: after a sentence, or else between words, or else anywhere, but in no formula. */
function cutUp(text: string): string[] {
  const parts: string[] = [];
  let left = text;
  while (left.length > LENGTH) {
    const start = left.slice(0, LENGTH);
    const words = [...withoutFormulas(start).matchAll(/\s(?=\S)/g)].map(({ index }) => index + 1);
    const at = sentenceStarts(start).findLast((at) => at > LENGTH / 2) ?? words.findLast((at) => at > LENGTH / 2) ?? LENGTH;
    // Not between the halves of a sign that takes two places.
    const end = /[\uD800-\uDBFF]/.test(left.charAt(at - 1)) ? at - 1 : at;
    parts.push(left.slice(0, end).trimEnd());
    left = left.slice(end);
  }
  return [...parts, left];
}

/** Puts blocks together into pieces. */
function packed(blocks: Block[]): Piece[] {
  // The headings that split a text at the top always begin a piece, because its Chapters may be named after them.
  const levels = blocks.flatMap(({ level }) => level ?? []);
  const top = [1, 2, 3, 4, 5, 6].find((level) => levels.filter((one) => one === level).length > 1) ?? 0;
  const pieces: Piece[] = [];
  let heading: string | undefined;
  let current: Block[] = [];
  const lengthOf = (some: Block[]) => some.reduce((sum, { text }) => sum + text.length, 0);

  const end = () => {
    if (current.length === 0) return;
    const text = current.map(({ text }) => text).join("\n\n");
    const titles = headingsIn(text);
    const first = titles[0]?.index === 0 ? titles[0] : undefined;
    pieces.push({ text, heading: first ? plainTitle(first.title) || heading : heading });
    heading = plainTitle(titles.at(-1)?.title ?? "") || heading;
    current = [];
  };

  for (const block of blocks) {
    const hasText = current.some(({ level }) => level === undefined);
    if (block.level !== undefined) {
      if (hasText && (block.level <= top || lengthOf(current) >= SHORTEST)) end();
    } else if (hasText && lengthOf(current) + block.text.length > LENGTH) {
      // A heading goes with what it is about.
      const last = current.findLastIndex(({ level }) => level === undefined);
      const kept = current.splice(last + 1);
      end();
      current = kept;
    }
    current.push(block);
  }
  end();
  return pieces;
}
