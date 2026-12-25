import type { Element, ElementContent, Root } from "hast";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { SHOWN_CITATION } from "../../convex/citations";
import { usePanel } from "@/lib/reader";
import type { Cited } from "@/lib/reader";

/** The Citations of the reply around a text. Apart from the text, so that it isn't typeset again with each new list. */
export const CitationsContext = createContext<Cited[] | undefined>(undefined);

// Attributes of the element that `markCitations` makes, so they are text.
type CitationProps = {
  /** Its place among the reply's page numbers, from 0. */
  nth?: string;
  /** How many of them there are. */
  of?: string;
  children?: ReactNode;
};

/** A page number in a reply, which opens the page beside the Thread. */
export function CitationButton(props: CitationProps) {
  const citations = useContext(CitationsContext);
  const { openCitation } = usePanel();
  // If they don't match one to one, the page could be another one's.
  const cited = citations?.length === Number(props.of) ? citations[Number(props.nth)] : undefined;
  if (!cited) return <>{props.children}</>;
  return (
    <button
      type="button"
      className="inline rounded-xs text-primary select-text hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      onClick={() => openCitation(cited)}
    >
      {props.children}
    </button>
  );
}

/** Puts each page number in a text into a `cite` element, which knows its place among them. */
export function markCitations() {
  return (tree: Root) => {
    const found: Element[] = [];
    let count = 0;
    const visit = (parent: Root | Element, isCode: boolean) => {
      const children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "element") visit(child, isCode || child.tagName === "code");
        if (child.type !== "text") return child.type === "doctype" ? [] : [child];
        const numbers = child.value.match(SHOWN_CITATION) ?? [];
        // Code and formulas stay as they are, but one in them has its place too.
        if (isCode || numbers.length === 0) {
          count += numbers.length;
          return [child];
        }
        return child.value.split(SHOWN_CITATION).flatMap((value, i): ElementContent[] => {
          const text = { type: "text", value } as const;
          const number = numbers[i];
          if (number === undefined) return [text];
          const cite: Element = {
            type: "element",
            tagName: "cite",
            properties: { nth: String(count++) },
            children: [{ type: "text", value: number }],
          };
          found.push(cite);
          return [text, cite];
        });
      });
      parent.children = children;
    };
    visit(tree, false);
    for (const { properties } of found) properties.of = String(count);
  };
}
