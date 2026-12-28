import type { Element, ElementContent, Root, Text } from "hast";
import type { Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Typeset } from "@/components/typeset";
import { findWords } from "@/lib/cited-words";
import type { Leaf, Marked } from "@/lib/cited-words";

type BookTextProps = {
  text: string;
  /** The words of a Citation, as they stand in the text. */
  words?: string;
};

/** Text from a page of a book, with its maths typeset and the cited words marked. */
export function BookText({ text, words = "" }: BookTextProps) {
  return (
    <Typeset
      text={text}
      className="from-book"
      remark={remark}
      rehype={[tagsOfLetters, [markWords, words]]}
    />
  );
}

// For the tables. A single ~ is a sign like any other.
const remark: NonNullable<Options["remarkPlugins"]> = [[remarkGfm, { singleTilde: false }]];

type Parent = Root | Element;

/** Makes the few tags that say how letters are set into elements. Any other HTML becomes text. */
function tagsOfLetters() {
  return (tree: Root) => {
    const visit = (parent: Parent) => {
      const children = withTags(parent.children);
      parent.children = children;
      for (const child of children) if (child.type === "element") visit(child);
    };
    visit(tree);
  };
}

function withTags(nodes: Root["children"]): ElementContent[] {
  const made: ElementContent[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || node.type === "doctype") continue;
    if (node.type !== "raw") {
      made.push(node);
      continue;
    }
    const [, tagName] = /^<(sup|sub|u|br)\s*\/?>$/.exec(node.value) ?? [];
    const end = nodes.findIndex((one, j) => j > i && one.type === "raw" && one.value === `</${tagName}>`);
    if (tagName === "br") made.push({ type: "element", tagName, properties: {}, children: [] });
    else if (tagName && end !== -1) {
      made.push({ type: "element", tagName, properties: {}, children: withTags(nodes.slice(i + 1, end)) });
      i = end;
    } else made.push({ type: "text", value: node.value });
  }
  return made;
}

/** Puts the words into `mark` elements. */
function markWords(words: string) {
  return (tree: Root) => {
    const leaves: Leaf<Text | Element>[] = [];
    const visit = (parent: Parent) => {
      let number = parent.type === "element" && parent.tagName === "ol" ? Number(parent.properties.start ?? 1) : undefined;
      for (const child of parent.children) {
        // The words may have it, but here the browser writes it.
        if (number !== undefined && child.type === "element") leaves.push({ text: String(number++) });
        if (child.type === "text") leaves.push({ node: child, text: child.value });
        else if (child.type === "element") {
          const formula = formulaIn(child);
          if (formula === undefined) visit(child);
          else leaves.push({ node: child, text: formula });
        }
      }
    };
    visit(tree);
    const marked = new Map(findWords(leaves, words).map((one) => [one.node, one]));
    if (marked.size === 0) return;
    const replace = (parent: Parent) => {
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "doctype") return [];
        const found = child.type === "text" || child.type === "element" ? marked.get(child) : undefined;
        if (found) return withMark(found);
        if (child.type === "element") replace(child);
        return [child];
      });
    };
    replace(tree);
  };
}

/** The LaTeX of a formula that is still to be typeset. */
function formulaIn(element: Element): string | undefined {
  const [first] = element.children;
  if (element.tagName === "pre" && first?.type === "element") return formulaIn(first);
  const { className } = element.properties;
  if (!Array.isArray(className) || !className.some((name) => name === "math-inline" || name === "math-display")) {
    return undefined;
  }
  return first?.type === "text" ? first.value : undefined;
}

function withMark({ node, from, to }: Marked<Text | Element>): ElementContent[] {
  if (node.type === "element") {
    const className = node.tagName === "pre" ? ["block"] : [];
    return [{ type: "element", tagName: "mark", properties: { className }, children: [node] }];
  }
  const text = (value: string): Text[] => (value === "" ? [] : [{ type: "text", value }]);
  const mark: Element = { type: "element", tagName: "mark", properties: {}, children: text(node.value.slice(from, to)) };
  return [...text(node.value.slice(0, from)), mark, ...text(node.value.slice(to))];
}
