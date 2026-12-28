"use client";

/** What a saved web page and an EPUB's own pages have in common: a file with numbered pieces, shown in a frame that runs nothing and loads nothing from outside. */
import DOMPurify from "dompurify";
import { ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { lettersOf } from "../../convex/bookContents";
import { sure } from "../../convex/checks";
import { isElement, isText } from "../../convex/dom";
import { ATTRIBUTES, pictureOf, TAGS } from "../../convex/savedCopy";
import type { Entry } from "@/components/go-to";
import { Button } from "@/components/ui/button";
import { findWords } from "@/lib/cited-words";
import type { Leaf, Marked } from "@/lib/cited-words";
import { fromApp } from "@/lib/stored-file";

/** Where a link in the page leads, in full. It is opened only from here. */
export function LinkBar({ address, onClose }: { address: string; onClose: () => void }) {
  return (
    <div role="group" aria-label="A link in the page" className="flex items-start gap-2 border-t bg-background px-3 py-2">
      <p role="status" className="max-h-24 min-w-0 flex-1 overflow-y-auto py-1 text-sm break-all">
        {address}
      </p>
      <Button variant="outline" size="sm" asChild>
        <a href={address} target="_blank" rel="noopener noreferrer" onClick={onClose}>
          <ExternalLink />
          Open
        </a>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Close the link" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

/** Loads the file and keeps only what belongs in a saved copy, whatever is in it. */
export function useCopy(fileUrl: string | undefined) {
  const [loaded, setLoaded] = useState<{ copy: HTMLElement; fileUrl: string }>();
  const [failed, setFailed] = useState<string>();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!fileUrl) return;
    const closing = new AbortController();
    const { signal } = closing;
    const load = async () => {
      const response = await fetch(fromApp("file", fileUrl), { signal });
      if (!response.ok) throw new Error(`The file was answered with ${response.status}.`);
      const cleaned = clean(await response.text());
      if (!signal.aborted) setLoaded({ copy: cleaned, fileUrl });
    };
    load().catch((error: unknown) => {
      if (signal.aborted) return;
      console.error(error);
      setFailed(fileUrl);
    });
    return () => closing.abort();
  }, [fileUrl, tries]);

  return {
    // Not that of another page, while the next one comes.
    copy: loaded?.fileUrl === fileUrl ? loaded?.copy : undefined,
    hasFailed: fileUrl !== undefined && failed === fileUrl,
    openAgain: () => {
      setFailed(undefined);
      setTries((tries) => tries + 1);
    },
  };
}

/** The numbered pieces of a copy, with links only to the web and pictures only from the file itself. */
function clean(html: string) {
  const purify = DOMPurify(window);
  purify.addHook("uponSanitizeAttribute", (element, attribute) => {
    const { attrName, attrValue } = attribute;
    if (attrName === "src") attribute.keepAttr = element.nodeName === "IMG" && /^data:image\//i.test(attrValue);
    if (attrName === "href") attribute.keepAttr = element.nodeName === "A" && /^https?:\/\//i.test(attrValue);
  });
  const cleaned = sure(purify.sanitize(html, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    ADD_DATA_URI_TAGS: ["img"],
    // With the inside of forms, which would lead out of the frame, gone too.
    FORBID_CONTENTS: ["button", "head", "script", "select", "style", "svg", "template", "textarea", "title"],
    RETURN_DOM_FRAGMENT: true,
  }));
  const copy = document.createElement("div");
  copy.lang = /<html[^>]*\slang="([\w-]+)"/.exec(html)?.[1] ?? "";
  for (const piece of cleaned.querySelectorAll("section[data-piece]")) {
    piece.className = "markdown from-book pb-4";
    copy.append(piece);
  }
  for (const link of copy.querySelectorAll("a")) {
    if (link.dataset.to !== undefined) {
      // Only so that the keyboard finds it. This page goes there.
      link.setAttribute("href", "#");
      continue;
    }
    // The frame itself never goes anywhere.
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = link.href;
  }
  return copy;
}

// The frame has the page policy too. This one is stricter: whatever it shows is put into it.
const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";
const SHELL =
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
  // Or it would look up the names in links.
  `<meta http-equiv="x-dns-prefetch-control" content="off"></head><body class="saved-page"></body></html>`;

/** The styles of the app. */
function looks() {
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  return rules.map(({ cssText }) => cssText).join("\n");
}

/** Where a link in a book leads: a piece, and mostly a numbered place in it. */
export type BookPlace = { piece: number; anchor?: string };

type FrameProps = {
  title: string;
  copy: HTMLElement;
  onReady: (frame: HTMLIFrameElement | undefined) => void;
  /** A link to the web was pressed. */
  onLink: (address: string) => void;
  /** A link to another place in the same book was. */
  onGo?: (to: BookPlace) => void;
};

/** The copy in its frame, which is as high as the copy. So it is this page that scrolls: a frame without scripts tells some browsers' pages of no scrolling. */
export function Frame({ title, copy, onReady, onLink, onGo }: FrameProps) {
  const [loaded, setLoaded] = useState<HTMLIFrameElement>();

  const fill = useCallback(
    (frame: HTMLIFrameElement) => {
      const inside = sure(frame.contentDocument);
      const body = sure(inside.body);
      const stopped = new AbortController();
      const { signal } = stopped;
      const style = inside.createElement("style");
      style.textContent = looks();
      inside.head.replaceChildren(...inside.head.querySelectorAll("meta"), style);
      body.replaceChildren(inside.importNode(copy, true));

      const setTheme = () => {
        const { theme } = document.documentElement.dataset;
        if (theme === undefined) delete inside.documentElement.dataset.theme;
        else inside.documentElement.dataset.theme = theme;
      };
      setTheme();
      const themes = new MutationObserver(setTheme);
      themes.observe(document.documentElement, { attributeFilter: ["data-theme"] });

      const setHeight = () => void (frame.style.height = `${Math.ceil(body.getBoundingClientRect().height)}px`);
      const heights = new ResizeObserver(setHeight);
      heights.observe(body);

      inside.addEventListener(
        "click",
        (event) => {
          const { target } = event;
          const link = isNode(target) && isElement(target) ? target.closest("a") : undefined;
          if (!link) return;
          // Where a browser doesn't tell of this, the link opens in a new tab.
          event.preventDefault();
          const { to } = link.dataset;
          if (to === undefined) return onLink(link.href);
          const [piece, anchor] = to.split(" ");
          onGo?.({ piece: Number(piece), anchor });
        },
        { signal },
      );
      // Until they are in, what is below them moves.
      void Promise.allSettled([...inside.images].map((image) => image.decode())).then(() => {
        if (signal.aborted) return;
        setHeight();
        onReady(frame);
      });
      return () => {
        stopped.abort();
        themes.disconnect();
        heights.disconnect();
        onReady(undefined);
      };
    },
    [copy, onLink, onGo, onReady],
  );

  useEffect(() => (loaded ? fill(loaded) : undefined), [loaded, fill]);

  return (
    <iframe
      title={title}
      // No scripts, not even its own. This page reaches into it to mark words, and a link opens outside of it.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={SHELL}
      onLoad={({ currentTarget }) => {
        // Some browsers load an empty page first.
        if (currentTarget.contentDocument?.body.className === "saved-page") setLoaded(currentTarget);
      }}
      className="block w-full"
    />
  );
}

export function pieceOf(holder: ParentNode, n: number) {
  return holder.querySelector<HTMLElement>(`[data-piece="${n}"]`);
}

/** The heading in a piece that an entry of the contents is about. */
export function headingInCopy(piece: HTMLElement, { title, nth }: Entry) {
  return [...piece.querySelectorAll<HTMLElement>("[data-title]")].filter(({ dataset }) => lettersOf(dataset.title ?? "") === lettersOf(title))[nth];
}

/** Marks the words of a Citation in a piece, and returns what takes the marks away. */
export function mark(piece: HTMLElement, words: string) {
  const undo = findWords(leavesOf(piece), words).map(({ node, from, to }: Marked<Text | Element>) => {
    const inside = piece.ownerDocument;
    const made = inside.createElement("mark");
    if (isText(node)) {
      const wanted = node.splitText(from);
      wanted.splitText(to - from);
      wanted.replaceWith(made);
      made.append(wanted);
    } else {
      node.replaceWith(made);
      made.append(node);
    }
    return () => {
      const parent = made.parentNode;
      made.replaceWith(...made.childNodes);
      parent?.normalize();
    };
  });
  return () => {
    for (const one of undo) one();
  };
}

/** The texts and formulas of a piece, in a copy or as the app sets it, with the letters that its Markdown has for each. */
export function leavesOf(parent: Node): Leaf<Text | Element>[] {
  // In a cell of a table, the Markdown has no numbers.
  const isNumbered = isElement(parent) && parent.localName === "ol" && !parent.closest("td, th");
  let number = isNumbered ? Number(parent.getAttribute("start") ?? 1) : undefined;
  return [...parent.childNodes].flatMap((child): Leaf<Text | Element>[] => {
    if (isText(child)) return [{ node: child, text: child.data }];
    if (!isElement(child)) return [];
    // The app's own typesetting has the letters more than once, and keeps the LaTeX with them.
    const latex = child.getAttribute("data-latex") ?? (child.classList.contains("katex") ? (child.querySelector("annotation")?.textContent ?? "") : null);
    if (latex !== null) return [{ node: child, text: latex }];
    if (child.localName === "img") return [{ node: child, text: pictureOf(child.getAttribute("alt")) }];
    // The words may have it, but here the browser writes it.
    return number === undefined ? leavesOf(child) : [{ text: String(number++) }, ...leavesOf(child)];
  });
}

function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}
