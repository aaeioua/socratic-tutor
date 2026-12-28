// How maths is marked in Markdown. Used by the page as well.

// Code, which is left as it is.
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/;

// A formula in single dollar signs, or else one that starts a price.
const FORMULA_OR_PRICE = /(?<![\\$])\$(?:(?![\s$])(?:\\.|[^$\\])*?(?<!\s)\$(?![\d$])|(?=\d))/g;

/** Models also write maths as \(...\) and \[...\], or put $$...$$ on one line. */
export function withDollarSigns(text: string) {
  return text
    .split(CODE)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replaceAll(/^([ \t]*)(?<!\\)\\\[([\s\S]+?)\\\][ \t]*$/gm, ownLines)
        .replaceAll(/^([ \t]*)\$\$([^$]+)\$\$[ \t]*$/gm, ownLines)
        .replaceAll(/(?<!\\)\\\[([\s\S]+?)\\\]/g, (_, maths: string) => `$$${maths}$$`)
        .replaceAll(FORMULA_OR_PRICE, (found) => (found === "$" ? String.raw`\$` : found))
        .replaceAll(/(?<!\\)\\\((.+?)\\\)/g, (_, maths: string) => `$${maths}$`);
    })
    .join("");
}

function ownLines(_: string, indent: string, maths: string) {
  return `${indent}$$\n${indent}${maths.trim()}\n${indent}$$`;
}
