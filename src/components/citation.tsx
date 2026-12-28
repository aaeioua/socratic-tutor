import type { Element, ElementContent, Root } from "hast";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MARK, SHOWN_CITATION } from "../../convex/citations";
import { Quote } from "@/components/quote";
import { useNarrow } from "@/lib/phone";
import { pressedNow, putBack } from "@/lib/pressed";
import type { Pressed } from "@/lib/pressed";
import { usePanel } from "@/lib/reader";
import type { Cited } from "@/lib/reader";

/** The page number whose lines are open in the Thread, by its place in the reply. */
type Opened = { nth: string; pressed: Pressed };

type Reply = {
  citations?: Cited[];
  opened?: Opened;
  onPress: (nth: string, button: HTMLElement) => void;
};

const ReplyContext = createContext<Reply>({ onPress: () => undefined });

/** Holds the Citations of the reply in it. Apart from its text, so that it isn't typeset again with each new list. */
export function Citations(props: { of?: Cited[]; children: ReactNode }) {
  const [opened, setOpened] = useState<Opened>();
  const last = useRef<Pressed>(undefined);
  const onPress = (nth: string, button: HTMLElement) => {
    const pressed = pressedNow(button);
    last.current = pressed;
    setOpened(opened?.nth === nth ? undefined : { nth, pressed });
  };
  useLayoutEffect(() => {
    if (last.current) putBack(last.current);
  }, [opened]);
  return <ReplyContext value={{ citations: props.of, opened, onPress }}>{props.children}</ReplyContext>;
}

// Attributes of the elements that `markCitations` makes, so they are text.
type CitationProps = {
  /** Its place among the reply's page numbers, from 0. */
  nth?: string;
  /** How many of them there are. */
  of?: string;
  children?: ReactNode;
};

/** A page number in a reply. It opens the page beside the Thread, or on a phone the quoted lines under it. */
export function CitationButton({ nth = "", of, children }: CitationProps) {
  const { citations, opened, onPress } = useContext(ReplyContext);
  const { openCitation } = usePanel();
  const narrow = useNarrow();
  // If they don't match one to one, the page could be another one's.
  const cited = citations?.length === Number(of) ? citations[Number(nth)] : undefined;
  if (!cited) return <>{children}</>;
  return (
    <button
      type="button"
      aria-expanded={narrow ? opened?.nth === nth : undefined}
      // On a phone, what takes the press is larger than what shows.
      className="inline rounded-xs text-primary select-text hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-2.5"
      onClick={({ currentTarget }) => {
        if (narrow) onPress(nth, currentTarget);
        else openCitation(cited);
      }}
    >
      {children}
    </button>
  );
}

/** The place under a paragraph for the quoted lines of the page numbers in it, on a phone. */
export function QuoteUnder({ nths = "" }: { nths?: string; children?: ReactNode }) {
  const { citations, opened } = useContext(ReplyContext);
  const narrow = useNarrow();
  if (!narrow || !opened || !nths.split(" ").includes(opened.nth)) return null;
  const cited = citations?.[Number(opened.nth)];
  return cited && <Quote key={opened.nth} cited={cited} pressed={opened.pressed} />;
}

const BLOCKS = new Set(["p", "ul", "ol", "pre", "blockquote", "table", "hr", "h1", "h2", "h3", "h4", "h5", "h6"]);
/** What has blocks in it, or text in their place. */
const HOLDERS = new Set(["li", "blockquote"]);

/**
 * Puts each page number in a text into a `cite` element, which knows its place among
 * them, and a `figure` for their quoted lines under each block that has some.
 */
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
            children: [{ type: "text", value: number.replaceAll(MARK, "") }],
          };
          found.push(cite);
          return [text, cite];
        });
      });
      parent.children = children;
    };
    visit(tree, false);
    addPlaces(tree);
    for (const { properties } of found) properties.of = String(count);
  };
}

/** Puts a `figure` after each block with page numbers in it, and returns those that still need one. */
function addPlaces(parent: Root | Element): string[] {
  const holdsBlocks = parent.type === "root" || HOLDERS.has(parent.tagName);
  let nths: string[] = [];
  const place = (): Element[] => {
    if (nths.length === 0) return [];
    const figure: Element = { type: "element", tagName: "figure", properties: { nths: nths.join(" ") }, children: [] };
    nths = [];
    return [figure];
  };
  const children = parent.children.flatMap((child): ElementContent[] => {
    if (child.type === "doctype") return [];
    if (child.type !== "element") return [child];
    const isBlock = holdsBlocks && BLOCKS.has(child.tagName);
    // Those in the text of a list's entry, before what stands under it.
    const before = isBlock ? place() : [];
    if (child.tagName === "cite") nths.push(String(child.properties.nth));
    else nths.push(...addPlaces(child));
    return [...before, child, ...(isBlock ? place() : [])];
  });
  parent.children = holdsBlocks ? [...children, ...place()] : children;
  return nths;
}
