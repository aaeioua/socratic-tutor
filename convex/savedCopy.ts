/**
 * What the saved copy of a page is made of. The app keeps only these when it saves one, and the page once more
 * before it shows one, whatever is in the file.
 *
 * A copy's text stands in numbered pieces, `<section data-piece="1">`, which are the "pages" that a Citation gives.
 * Each formula has its LaTeX in `data-latex`, and each heading its plain title in `data-title`. In a book, a link to
 * another place in it has the piece in `data-to`, and after that mostly the number of the place, which is among those in
 * `data-anchor` there.
 */
import type { Infer } from "convex/values";
import { v } from "convex/values";

/** Where a web page came from, and when it was saved. */
export const pageOrigin = v.object({ address: v.string(), savedAt: v.number() });
export type PageOrigin = Infer<typeof pageOrigin>;

/** The address of a page, link or picture, if it is on the web. */
export function webUrl(address: string, base?: string | URL) {
  const url = URL.canParse(address, base) ? new URL(address, base) : undefined;
  return url && /^https?:$/.test(url.protocol) ? url : undefined;
}

/** Those that stand in a line of text. */
export const INLINE = ["a", "b", "br", "code", "em", "i", "img", "math", "s", "strong", "sub", "sup", "u"];
/** Those that can have paragraphs in them, or only a line of text. */
export const HOLDERS = ["blockquote", "dd", "dt", "figcaption", "figure", "li", "td", "th", "caption"];
export const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];
/** What can be directly inside each of these. */
export const INSIDE: Record<string, string[]> = {
  ul: ["li"],
  ol: ["li"],
  dl: ["dt", "dd"],
  table: ["caption", "thead", "tbody", "tfoot", "tr"],
  thead: ["tr"],
  tbody: ["tr"],
  tfoot: ["tr"],
  tr: ["td", "th"],
};

/** The parts of MathML that say how a formula looks. The others lead elsewhere or hold any HTML. */
export const MATHS = [
  ..."math menclose merror mfenced mfrac mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow".split(" "),
  ..."ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover none semantics".split(" "),
];
export const MATHS_ATTRIBUTES = [
  ..."accent accentunder close columnalign columnlines columnspacing columnspan depth display displaystyle fence".split(" "),
  ..."height largeop linethickness lspace mathvariant maxsize minsize movablelimits notation open rowalign rowlines".split(" "),
  ..."rowspacing rowspan rspace scriptlevel separator separators stretchy symmetric voffset width".split(" "),
];

export const TAGS = [...INLINE, ...HOLDERS, ...HEADINGS, ...Object.keys(INSIDE), "hr", "p", "pre", "section", ...MATHS];
export const ATTRIBUTES = [
  ..."alt colspan height href rowspan src start width data-anchor data-latex data-piece data-title data-to".split(" "),
  ...MATHS_ATTRIBUTES,
];

/** What stands for a picture that isn't there, and for each one in what the model gets. */
export function pictureOf(description?: string | null) {
  const plain = (description ?? "").replaceAll(/[[\]]/g, "").replaceAll(/\s+/g, " ").trim();
  return plain === "" ? "[Picture]" : `[Picture: ${plain}]`;
}
