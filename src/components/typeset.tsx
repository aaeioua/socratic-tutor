import "katex/dist/katex.min.css";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import type { Components, Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { cn } from "@/lib/utils";

type TypesetProps = {
  text: string;
  className?: string;
  /** What else is Markdown in it, besides maths. */
  remark?: NonNullable<Options["remarkPlugins"]>;
  /** What is done to it before its formulas are typeset, while they are still code. */
  rehype?: NonNullable<Options["rehypePlugins"]>;
  components?: Components;
};

/**
 * Shows Markdown with its maths typeset. The text may be hostile: HTML in it
 * stays text, and nothing in it is loaded or opened by itself.
 */
export function Typeset({ text, className, remark = [], rehype = [], components }: TypesetProps) {
  return (
    <div className={cn("markdown", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkMath, ...remark]}
        // `maxSize` keeps a formula from covering the rest of the page.
        rehypePlugins={[...rehype, [rehypeKatex, { strict: "ignore", errorColor: "currentColor", maxSize: 20 }]]}
        components={{ ...inert, ...components }}
      >
        {withDollarSigns(text)}
      </ReactMarkdown>
    </div>
  );
}

const inert: Components = {
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  img: ({ src, alt }) => (
    <>
      [Picture: {alt} {typeof src === "string" && src}]
    </>
  ),
};

/** A link with its full address in view, because its text can claim any other. */
function Link({ href, children }: { href?: string; children?: ReactNode }) {
  const address = webAddress(href);
  if (!address) return <>{children}</>;
  return (
    <>
      {children !== address && <>{children} </>}
      <a href={address} target="_blank" rel="noopener noreferrer">
        {address}
      </a>
    </>
  );
}

function webAddress(href = "") {
  // Not `URL.parse`, which phones have had only since 2024.
  const url = URL.canParse(href) ? new URL(href) : undefined;
  return url && /^https?:$/.test(url.protocol) ? url.href : undefined;
}

// Code, which is left as it is.
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/;

// A formula in single dollar signs, or else one that starts a price.
const FORMULA_OR_PRICE = /(?<![\\$])\$(?:(?![\s$])(?:\\.|[^$\\])*?(?<!\s)\$(?![\d$])|(?=\d))/g;

/** Models also write maths as \(...\) and \[...\], or put $$...$$ on one line. */
function withDollarSigns(text: string) {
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
