"use node";

/**
 * Gives each formula of a web page the LaTeX that its author wrote, or else what its MathML means, before the article is
 * picked out. Left to itself, Defuddle takes the letters of some formulas, without their exponents and brackets.
 */
import { MathMLToLaTeX } from "mathml-to-latex";
import { fieldsOf } from "./checks";
import { isElement, isText } from "./dom";

// The environments that MathJax also sets without dollar signs or brackets around them.
const ENVIRONMENTS = String.raw`\\begin\{((?:equation|align|alignat|gather|multline|eqnarray)\*?)\}[^]*?\\end\{\1\}`;
const DELIMITED = new RegExp(
  `${ENVIRONMENTS}|${String.raw`\$\$([^]+?)\$\$|\\\[([^]+?)\\\]|\\\(([^]+?)\\\)|(?<!\\)\$([^\s$](?:[^$]*[^\s$])?)\$(?!\d)`}`,
  "g",
);
// Between single dollar signs, anything else may be about prices.
const LOOKS_LIKE_LATEX = /\\[a-zA-Z]|[_^{}]|^[a-zA-Z]$/;
const NUMBERED = /^\\begin\{equation\}([^]*)\\end\{equation\}$/;
const REFERENCE = /(?:\\\(\s*)?\\(?:eq)?ref\{([^{}]+)\}(?:\s*\\\))?/g;
const LABEL = /\\label\{([^{}]*)\}/g;
// What typesets a page's LaTeX in the browser.
const TYPESETTER = /mathjax|katex/i;
// In these, it is only shown.
const AS_WRITTEN = "script, style, pre, code, textarea, math, .katex, .MathJax, mjx-container";

export function prepareMaths(document: Document) {
  for (const math of document.querySelectorAll("math")) {
    const latex = latexOf(math);
    if (latex) math.setAttribute("data-latex", latex);
  }
  const scripts = [...document.querySelectorAll("script")];
  if (scripts.some((script) => TYPESETTER.test(script.getAttribute("src") ?? script.textContent ?? ""))) setLatex(document);
}

function latexOf(math: Element): string {
  const written = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? math.getAttribute("alttext");
  const latex = written?.trim() || wikiSource(math) || converted(math);
  // Wikipedia puts each one between these.
  return /^\{\\(?:display|text)style ([^]*)\}$/.exec(latex)?.[1]?.trim() ?? latex;
}

/** What was typed on Wikipedia, in some of its pages. */
function wikiSource(math: Element): string | undefined {
  try {
    const source = fieldsOf(fieldsOf(JSON.parse(math.getAttribute("data-mw") ?? "{}")).body).extsrc;
    return typeof source === "string" ? source.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** What some MathML means, or "" if that can't be told. */
export function converted(math: Element) {
  try {
    return MathMLToLaTeX.convert(math.outerHTML).trim();
  } catch (error) {
    // The letters are still there.
    console.error("A formula couldn't be converted:", error);
    return "";
  }
}

/** Makes formulas of the LaTeX in a page's text, and numbers its equations as MathJax does. */
function setLatex(document: Document) {
  const numbers = new Map<string, number>();
  let count = 0;
  const numbered = (latex: string) => {
    const equation = NUMBERED.exec(latex)?.[1];
    if (equation !== undefined) {
      count++;
      for (const [, label = ""] of latex.matchAll(LABEL)) numbers.set(label, count);
    }
    const plain = (equation ?? latex).replaceAll(LABEL, "").trim();
    return equation === undefined ? plain : `${plain} \\tag{${count}}`;
  };
  // The parser begins a new text at some signs, such as &.
  document.body.normalize();
  const texts = textsIn(document.body);
  // Those that are named before they come are known only after all of them.
  const formulas = texts.flatMap((text) => {
    if (!/\$|\\[[(b]/.test(text.data)) return [];
    const found = [...text.data.matchAll(DELIMITED)].flatMap(({ 0: whole, 2: dollars, 3: square, 4: round, 5: dollar, index }) => {
      if (dollar !== undefined && !LOOKS_LIKE_LATEX.test(dollar)) return [];
      const line = round ?? dollar;
      // A reference to an equation is put in as text.
      if (line !== undefined && line.replaceAll(REFERENCE, "").trim() === "") return [];
      return [{ latex: numbered((line ?? dollars ?? square ?? whole).trim()), isDisplay: line === undefined, index, whole }];
    });
    return found.length > 0 ? [{ text, found }] : [];
  });
  const named = (words: string) =>
    words.replaceAll(REFERENCE, (found, label: string) => (numbers.has(label) ? `(${numbers.get(label)})` : found));
  const isDone = new Set<Text>();
  for (const { text, found } of formulas) {
    const parts: Node[] = [];
    let end = 0;
    for (const { latex, isDisplay, index, whole } of found) {
      const math = document.createElement("math");
      math.setAttribute("data-latex", named(latex));
      math.setAttribute("display", isDisplay ? "block" : "inline");
      math.textContent = named(latex);
      parts.push(document.createTextNode(named(text.data.slice(end, index))), math);
      end = index + whole.length;
    }
    isDone.add(text);
    text.replaceWith(...parts, document.createTextNode(named(text.data.slice(end))));
  }
  for (const text of texts) if (!isDone.has(text) && text.data.includes("ref{")) text.data = named(text.data);
}

function textsIn(node: Node): Text[] {
  return [...node.childNodes].flatMap((child) => {
    if (isText(child)) return [child];
    return isElement(child) && !child.matches(AS_WRITTEN) ? textsIn(child) : [];
  });
}
