"use node";

/**
 * The LaTeX of a formula in an EPUB, which has it as MathML or as a picture. What this gives can always be typeset:
 * if the usual conversion comes to something else, the formula is put together again part by part.
 */
import katex from "katex";
import { tidyLatex } from "./copyBlocks";
import { isElement, nameOf } from "./dom";
import { converted } from "./webMaths";

// The marks that stand over a letter, as the ones that go on the letter before them.
const ACCENTS: Record<string, string> = {
  "\u0302": String.raw`\hat`,
  "\u0303": String.raw`\tilde`,
  "\u0304": String.raw`\bar`,
  "\u0305": String.raw`\overline`,
  "\u0307": String.raw`\dot`,
  "\u0308": String.raw`\ddot`,
  "\u030C": String.raw`\check`,
  "\u20D7": String.raw`\vec`,
};
// What the conversion writes, and what KaTeX knows for the same.
const KNOWN: [RegExp, string | ((...found: string[]) => string)][] = [
  [/[\u2329\u27E8\u3008]/g, String.raw`\langle `],
  [/[\u232A\u27E9\u3009]/g, String.raw`\rangle `],
  [/\\hdots(?![a-zA-Z])/g, String.raw`\ldots`],
  [/\\overset\{\s*([\u0300-\u036F]|\u20D7)\s*\}/g, (whole, mark = "") => ACCENTS[mark] ?? whole],
  // A side without a bracket.
  [/\\(left|right)(?=\s+(?!\\?[()[\]{}|/<>.]|\\[a-zA-Z])|\s*$)/g, String.raw`\$1.`],
  [/\\unicode\{x([\da-f]{2,5})\}/gi, (_, code = "") => String.fromCodePoint(Number.parseInt(code, 16))],
];
// The Markdown of a formula ends at the sign itself, however it is written.
const DOLLAR = String.raw`\textdollar `;
// Between them, KaTeX sets any sign that it knows no command for.
const SPECIAL: Record<string, string> = {
  "\\": String.raw`\textbackslash `,
  "^": String.raw`\textasciicircum `,
  "~": String.raw`\textasciitilde `,
  $: DOLLAR,
};
const BRACKETS: Record<string, string> = { "{": String.raw`\{`, "}": String.raw`\}`, };
const PLAIN = /^[A-Za-z0-9.,:;!?()[\]|/+\-=<>*'\s]*$/;
// Signs that take no room of their own.
const INVISIBLE = /[\u200B-\u200D\u2060-\u2064\uFEFF]|\p{Variation_Selector}/gu;

export function canBeSet(latex: string, displayMode = false) {
  try {
    katex.renderToString(latex, { strict: "ignore", output: "mathml", displayMode });
    return true;
  } catch {
    return false;
  }
}

/** The LaTeX of some MathML: the author's own, or else what it means, or "" if there is nothing in it. */
export function latexOf(math: Element): string {
  // Some signs that no letter exists for are pictures.
  for (const sign of math.querySelectorAll("mglyph")) sign.replaceWith(math.ownerDocument.createTextNode(sign.getAttribute("alt") ?? ""));
  const own = tidyLatex(math.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? "");
  if (own && canBeSet(own)) return own;
  // In a book, this is mostly how the formula is read out.
  const said = math.getAttribute("alttext")?.trim() ?? "";
  if (/\\[a-zA-Z]/.test(said) && !/(?<!\\)%/.test(said) && canBeSet(said)) return said;
  const isDisplay = math.getAttribute("display") === "block";
  const visible = [...math.childNodes].some((node) => node.textContent?.trim());
  if (!visible) return said && inWords(said);
  const latex = known(converted(math)).replaceAll(String.raw`\$`, String.raw`\text{${DOLLAR}}`);
  return latex !== "" && canBeSet(latex, isDisplay) ? latex : inParts(math);
}

/** With other names for what KaTeX doesn't know. */
export function known(latex: string) {
  // The two kinds of replacement have types of their own.
  return KNOWN.reduce((text, [from, to]) => (typeof to === "string" ? text.replaceAll(from, to) : text.replaceAll(from, to)), latex);
}

/** The LaTeX that some books give beside the picture of a formula. */
export function latexOfPicture(image: Element): { latex: string; isDisplay: boolean } | undefined {
  const written = image.getAttribute("data-tex")?.trim() ?? "";
  const [, inLine, display] = /^\\\(([^]*)\\\)$|^\\\[([^]*)\\\]$/.exec(written) ?? [];
  const latex = tidyLatex(known(inLine ?? display ?? written));
  return latex !== "" && canBeSet(latex, display !== undefined) ? { latex, isDisplay: display !== undefined } : undefined;
}

function inWords(text: string) {
  const plain = text.replaceAll(/[\\^~$]/g, (sign) => SPECIAL[sign] ?? "").replaceAll(/[{}%&#_]/g, String.raw`\$&`);
  const whole = String.raw`\text{${plain}}`;
  if (canBeSet(whole)) return whole;
  // Some signs can only stand in maths.
  return plain
    .split(/([^\p{L}\p{N}\p{P}\s\\{}]+)/u)
    .map((part, i) => (part === "" ? "" : i % 2 === 0 ? String.raw`\text{${part}}` : canBeSet(part) ? part : String.raw`\text{?}`))
    .join("");
}

/** A formula put together from its parts, each with LaTeX that KaTeX surely knows. */
function inParts(math: Element) {
  const latex = partOf(math);
  return canBeSet(latex) ? latex : inWords((math.textContent ?? "").replaceAll(/\s+/g, " ").trim());
}

function partOf(node: Node): string {
  if (!isElement(node)) return "";
  const parts = [...node.children].filter((child) => !nameOf(child).startsWith("annotation")).map(partOf);
  const [first = "", second = "", third = ""] = parts;
  switch (nameOf(node)) {
    case "mi":
    case "mn":
    case "mo":
    case "ms":
    case "mtext":
      return letters(node.textContent ?? "");
    case "mfrac":
      return String.raw`\frac{${first}}{${second}}`;
    case "msqrt":
      return String.raw`\sqrt{${parts.join(" ")}}`;
    case "mroot":
      return String.raw`\sqrt[{${second}}]{${first}}`;
    case "msup":
      return `{${first}}^{${second}}`;
    case "msub":
      return `{${first}}_{${second}}`;
    case "msubsup":
      return `{${first}}_{${second}}^{${third}}`;
    case "mover": {
      const accent = ACCENTS[(node.children[1]?.textContent ?? "").trim()];
      if (accent) return `${accent}{${first}}`;
      return String.raw`\overset{${second}}{${first}}`;
    }
    case "munder":
      return String.raw`\underset{${second}}{${first}}`;
    case "munderover":
      return String.raw`\overset{${third}}{\underset{${second}}{${first}}}`;
    case "mfenced":
      return `${letters(node.getAttribute("open") ?? "(")}${parts.join(letters(node.getAttribute("separators") ?? ",").slice(0, 1))}${letters(node.getAttribute("close") ?? ")")}`;
    case "mtable":
      return String.raw`\begin{matrix}${parts.join(String.raw` \\ `)}\end{matrix}`;
    case "mtr":
    case "mlabeledtr":
      return parts.join(" & ");
    default:
      return parts.join(" ");
  }
}

function letters(written: string) {
  const text = known(written.replaceAll(INVISIBLE, "")).trim();
  if (BRACKETS[text]) return BRACKETS[text];
  if (/^\\[lr]angle$/.test(text)) return `${text} `;
  if (PLAIN.test(text) && text.length < 2) return text;
  if (/^[\d.,]+$/.test(text)) return text;
  return text === "" ? "" : canBeSet(text) && !/[\\{}$%&#_^~]|\s|[A-Za-z]{2}/.test(text) ? text : inWords(text);
}
