import type { Element, ElementContent, Root, Text } from "hast";
import type { Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { lettersIn } from "../../convex/citations";
import { Typeset } from "@/components/typeset";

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

/** A piece of text or a whole formula, with where its letters start among all of them. The number of a list's entry has no node. */
type Leaf = { node?: Text | Element; places: number[]; start: number };

/** Puts the words into `mark` elements. As on the server, only their letters and digits count. */
function markWords(words: string) {
  const wanted = lettersIn(words).letters;
  return (tree: Root) => {
    if (wanted === "") return;
    let letters = "";
    const leaves: Leaf[] = [];
    const add = (node: Leaf["node"], text: string) => {
      const own = lettersIn(text);
      leaves.push({ node, places: own.places, start: letters.length });
      letters += own.letters;
    };
    const visit = (parent: Parent) => {
      let number = parent.type === "element" && parent.tagName === "ol" ? Number(parent.properties.start ?? 1) : undefined;
      for (const child of parent.children) {
        // The words may have it, but here the browser writes it.
        if (number !== undefined && child.type === "element") add(undefined, String(number++));
        if (child.type === "text") add(child, child.value);
        else if (child.type === "element") {
          const formula = formulaIn(child);
          if (formula === undefined) visit(child);
          else add(child, formula);
        }
      }
    };
    visit(tree);
    const from = letters.indexOf(wanted);
    if (from === -1) return;
    const marked = new Map(
      leaves.flatMap(({ node, ...leaf }) =>
        node ? [[node, markedPart({ node, ...leaf }, from, from + wanted.length)] as const] : [],
      ),
    );
    const replace = (parent: Parent) => {
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "doctype") return [];
        const parts = child.type === "text" || child.type === "element" ? marked.get(child) : undefined;
        if (parts) return parts;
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

/** A leaf with its letters between `from` and `to` in a `mark`, or undefined if it has none of them. */
function markedPart({ node, places, start }: Required<Leaf>, from: number, to: number): ElementContent[] | undefined {
  const [first, last] = [Math.max(from - start, 0), Math.min(to - start, places.length) - 1];
  const [begin, end] = [places[first], places[last]];
  if (first > last || begin === undefined || end === undefined) return undefined;
  if (node.type === "element") {
    const className = node.tagName === "pre" ? ["block"] : [];
    return [{ type: "element", tagName: "mark", properties: { className }, children: [node] }];
  }
  // To its edges if the words go on beyond them, so that no gap is left before a formula.
  const [left, right] = [from < start ? 0 : begin, to > start + places.length ? node.value.length : end + 1];
  const text = (value: string): Text[] => (value === "" ? [] : [{ type: "text", value }]);
  const mark: Element = {
    type: "element",
    tagName: "mark",
    properties: {},
    children: text(node.value.slice(left, right)),
  };
  return [...text(node.value.slice(0, left)), mark, ...text(node.value.slice(right))];
}
