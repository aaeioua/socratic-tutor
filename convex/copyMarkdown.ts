"use node";

/**
 * A saved copy as Markdown, which the model gets and the Learner's phone shows beside a Citation: formulas as LaTeX,
 * pictures as their descriptions, links as their words. Its letters and digits are those of the copy in the same
 * order, so that the words of a Citation are found in both.
 */
import { isElement, nameOf } from "./dom";
import { HEADINGS, pictureOf } from "./savedCopy";

const BLOCKS = new Set([...HEADINGS, ..."blockquote dl figure hr ol p pre section table ul".split(" ")]);
const EMPHASIS: Record<string, string> = { b: "**", strong: "**", i: "*", em: "*" };
const LETTERS = new Set(["sub", "sup", "u"]);
// What would begin a heading, a quote, a list or a line of code there. In a number, the sign after it does.
const LINE_START = /^(\d{1,9}(?=[.)](?:\s|$)))?(?=#{1,6}(?:\s|$)|>|[-+](?:\s|$)|=+\s*$|-{3}|~~~|[.)])/;

/** One of a copy's blocks, or a section with several. */
export function copyMarkdown(element: Element): string {
  // The parser begins a new text at some signs, such as <.
  element.normalize();
  return blockText(element, nameOf(element)).trim();
}

function blockText(element: Element, name: string): string {
  const level = HEADINGS.indexOf(name) + 1;
  if (level > 0) {
    const title = line(element).replaceAll(/\\?\n/g, " ");
    return title === "" ? "" : `${"#".repeat(level)} ${title}`;
  }
  switch (name) {
    case "hr":
      return "---";
    case "pre":
      return fenced(element.textContent ?? "");
    case "table":
      return table(element);
    case "ul":
      return items(element, () => "-");
    case "ol": {
      const start = Number(element.getAttribute("start") ?? 1);
      return items(element, (i) => `${start + i}.`);
    }
    case "blockquote":
      return contents(element).replaceAll(/^/gm, "> ").replaceAll(/ +$/gm, "");
    default:
      return contents(element);
  }
}

/** Blocks with an empty line between them, or a line of text. */
function contents(element: Element): string {
  if (![...element.childNodes].some((node) => isInOwnLines(node))) return startOfLine(line(element));
  return [...element.childNodes]
    .map((node) => (isInOwnLines(node) ? blockText(node, nameOf(node)) : startOfLine(inline(node).trim())))
    .filter((text) => text !== "")
    .join("\n\n");
}

function isInOwnLines(node: Node): node is Element {
  const name = nameOf(node);
  return BLOCKS.has(name) || name === "dt" || name === "dd" || name === "figcaption" || name === "li" || name === "caption";
}

function items(list: Element, markOf: (i: number) => string) {
  return [...list.children]
    .map((item, i) => {
      const mark = markOf(i);
      const text = contents(item);
      return `${mark} ${text.replaceAll(/\n(?=[^\n])/g, `\n${" ".repeat(mark.length + 1)}`)}`.trimEnd();
    })
    .join("\n");
}

function fenced(code: string) {
  const fence = "`".repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map(({ length }) => length + 1)));
  return `${fence}\n${code}\n${fence}`;
}

function table(element: Element) {
  const rows: Element[] = [];
  const captions: string[] = [];
  for (const child of element.children) {
    if (nameOf(child) === "tr") rows.push(child);
    else if (nameOf(child) === "caption") captions.push(contents(child));
    else rows.push(...child.children);
  }
  const written = rows.map((row) =>
    [...row.children].flatMap((cell) => [
      cellText(cell).replaceAll("|", String.raw`\|`),
      ...Array.from({ length: Math.min(Number(cell.getAttribute("colspan") ?? 1), 50) - 1 }, () => ""),
    ]),
  );
  const width = Math.max(0, ...written.map(({ length }) => length));
  if (width === 0) return captions.join("\n\n");
  const lines = written.map((cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`);
  // Markdown has no table without a first line of names.
  return [...captions, [lines[0], `|${" --- |".repeat(width)}`, ...lines.slice(1)].join("\n")].filter(Boolean).join("\n\n");
}

/** All of a cell on one line, with its formulas in the line too. */
function cellText(node: Node): string {
  return [...node.childNodes]
    .map((child) => (isInOwnLines(child) ? ` ${nameOf(child) === "pre" ? codeSpan(child.textContent ?? "") : cellText(child)} ` : inline(child, true)))
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function line(element: Element) {
  return [...element.childNodes]
    .map((node) => inline(node))
    .join("")
    .replaceAll(/[ \t]*\n[ \t]*/g, "\n")
    .replaceAll(/[ \t]{2,}/g, " ")
    .trim();
}

function inline(node: Node, isInCell = false): string {
  if (node.nodeType === 3) return escaped((node.textContent ?? "").replaceAll(/\s+/g, " "));
  if (!isElement(node)) return "";
  const name = nameOf(node);
  const inside = () => [...node.childNodes].map((child) => inline(child, isInCell)).join("");
  if (name === "br") return isInCell ? " " : "\\\n";
  if (name === "img") return pictureOf(node.getAttribute("alt"));
  if (name === "code") return codeSpan(node.textContent ?? "");
  if (name === "math") {
    const latex = node.getAttribute("data-latex") ?? "";
    return node.getAttribute("display") === "block" && !isInCell ? `\n$$\n${latex}\n$$\n` : `$${latex}$`;
  }
  if (LETTERS.has(name)) return inside().trim() === "" ? inside() : `<${name}>${inside()}</${name}>`;
  const mark = EMPHASIS[name];
  if (!mark) return inside();
  // The marks count only beside a word.
  const [, before = "", text = "", after = ""] = /^(\s*)([^]*?)(\s*)$/.exec(inside()) ?? [];
  return text === "" || text.includes("$$\n") ? inside() : `${before}${mark}${text}${mark}${after}`;
}

function codeSpan(code: string) {
  const text = code.replaceAll(/\s+/g, " ").trim();
  if (text === "") return "";
  const mark = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map(({ length }) => length)) + 1);
  return mark.length > 1 ? `${mark} ${text} ${mark}` : `\`${text}\``;
}

/** Text that means nothing else in Markdown. */
function escaped(text: string) {
  return text
    .replaceAll(/[\\`*$]/g, String.raw`\$&`)
    .replaceAll(/<(?=[a-z/!?])|&(?=#?\w+;)|~(?=~)|\](?=[([:])/gi, String.raw`\$&`)
    // One inside a name is a sign like any other.
    .replaceAll(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, String.raw`\_`);
}

function startOfLine(text: string) {
  return text.replace(LINE_START, "$1\\");
}
