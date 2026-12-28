"use client";

import { useQuery } from "convex/react";
import DOMPurify from "dompurify";
import { ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { lettersOf } from "../../convex/bookContents";
import { sure } from "../../convex/checks";
import { isElement, isText } from "../../convex/dom";
import { ATTRIBUTES, pictureOf, TAGS } from "../../convex/savedCopy";
import type { PageOrigin } from "../../convex/savedCopy";
import { GoTo } from "@/components/go-to";
import type { Entry } from "@/components/go-to";
import { NotFound } from "@/components/quote";
import { Button } from "@/components/ui/button";
import { findWords } from "@/lib/cited-words";
import type { Leaf, Marked } from "@/lib/cited-words";
import type { Cited } from "@/lib/reader";
import { fromApp } from "@/lib/stored-file";
import { useTextPlace } from "@/lib/text-place";

type SavedPageProps = {
  source: Id<"sources">;
  name: string;
  origin: PageOrigin;
  /** Whether it has been read, so that its headings and pieces are known. */
  isReady: boolean;
  /** The piece at the top of the view, and how far through it. */
  place: number;
  /** The Citation that opened it, whose words are marked. */
  cited?: Cited;
  onMove: (place: number) => void;
};

/** A Source that is a web page: the copy that was saved of it, in a frame that runs nothing and loads nothing from outside. */
export function SavedPage({ source, name, origin, isReady, place: asked, cited, onMove }: SavedPageProps) {
  const contents = useQuery(api.textBook.contents, isReady ? { source } : "skip");
  const { copy, hasFailed, openAgain } = useCopy(useQuery(api.sources.fileUrl, { source }));
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // The frame, once the copy is in it as high as it is.
  const [frame, setFrame] = useState<HTMLIFrameElement>();
  // The address of the link that was pressed last.
  const [address, setAddress] = useState<string>();
  const [chosen, setChosen] = useState<Entry>();
  const citedPiece = cited && copy && pieceOf(copy, cited.page);
  const isMissing = citedPiece ? findWords(leavesOf(citedPiece), cited.words).length === 0 : false;
  const last = copy?.childElementCount ?? 1;
  // The file may have been replaced by a shorter one.
  const place = Math.max(1, Math.min(asked, last + 1));

  // Before the view goes to the words.
  useLayoutEffect(() => {
    const piece = cited && frame?.contentDocument && pieceOf(frame.contentDocument, cited.page);
    return piece ? mark(piece, cited.words) : undefined;
  }, [frame, cited]);

  const goThere = useTextPlace({
    view: (frame && scroller) ?? undefined,
    frame,
    place,
    last,
    cited,
    chosen,
    headingIn: (piece, { title, nth }) =>
      [...piece.querySelectorAll<HTMLElement>("[data-title]")].filter(({ dataset }) => lettersOf(dataset.title ?? "") === lettersOf(title))[nth],
    onMove,
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-1 border-b bg-background px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            Saved on {new Date(origin.savedAt).toLocaleDateString("en-GB", { dateStyle: "medium" })} from{" "}
            <a href={origin.address} target="_blank" rel="noopener noreferrer" title={origin.address} className="underline">
              {origin.address}
            </a>
          </p>
        </div>
        {contents && contents.length > 0 && (
          <GoTo
            contents={contents}
            onChoose={(entry) => {
              goThere();
              // A new object, so that it is gone to again.
              setChosen({ ...entry });
              onMove(entry.piece);
            }}
          />
        )}
      </div>
      {isMissing && (
        <div role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          <NotFound isText />
        </div>
      )}
      <div
        ref={setScroller}
        role="document"
        aria-label="The saved page"
        // So that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A region that scrolls has to take the focus.
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto bg-background outline-none"
      >
        {!frame && !hasFailed && (
          <p role="status" className="p-6 text-muted-foreground">
            Opening the page…
          </p>
        )}
        {hasFailed && (
          <div role="alert" className="space-y-3 p-6">
            <p>The saved page couldn&apos;t be opened.</p>
            <Button variant="outline" onClick={openAgain}>
              Try again
            </Button>
          </div>
        )}
        {copy && <Frame copy={copy} onReady={setFrame} onLink={setAddress} />}
      </div>
      {address !== undefined && <LinkBar address={address} onClose={() => setAddress(undefined)} />}
    </div>
  );
}

/** Where a link in the page leads, in full. It is opened only from here. */
function LinkBar({ address, onClose }: { address: string; onClose: () => void }) {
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
function useCopy(fileUrl: string | undefined) {
  const [copy, setCopy] = useState<HTMLElement>();
  const [hasFailed, setHasFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!fileUrl) return;
    const closing = new AbortController();
    const { signal } = closing;
    const load = async () => {
      const response = await fetch(fromApp("file", fileUrl), { signal });
      if (!response.ok) throw new Error(`The file was answered with ${response.status}.`);
      const cleaned = clean(await response.text());
      if (!signal.aborted) setCopy(cleaned);
    };
    load().catch((error: unknown) => {
      if (signal.aborted) return;
      console.error(error);
      setHasFailed(true);
    });
    return () => closing.abort();
  }, [fileUrl, tries]);

  return {
    copy,
    hasFailed,
    openAgain: () => {
      setHasFailed(false);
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

type FrameProps = {
  copy: HTMLElement;
  onReady: (frame: HTMLIFrameElement | undefined) => void;
  onLink: (address: string) => void;
};

/** The copy in its frame, which is as high as the copy. So it is this page that scrolls: a frame without scripts tells some browsers' pages of no scrolling. */
function Frame({ copy, onReady, onLink }: FrameProps) {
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
          onLink(link.href);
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
    [copy, onLink, onReady],
  );

  useEffect(() => (loaded ? fill(loaded) : undefined), [loaded, fill]);

  return (
    <iframe
      title="The saved page"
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

function pieceOf(holder: ParentNode, n: number) {
  return holder.querySelector<HTMLElement>(`[data-piece="${n}"]`);
}

/** Marks the words of a Citation in a piece, and returns what takes the marks away. */
function mark(piece: HTMLElement, words: string) {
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

/** The texts and formulas of a piece, with the letters that its Markdown has for each. */
function leavesOf(parent: Node): Leaf<Text | Element>[] {
  // In a cell of a table, the Markdown has no numbers.
  const isNumbered = isElement(parent) && parent.localName === "ol" && !parent.closest("td, th");
  let number = isNumbered ? Number(parent.getAttribute("start") ?? 1) : undefined;
  return [...parent.childNodes].flatMap((child): Leaf<Text | Element>[] => {
    if (isText(child)) return [{ node: child, text: child.data }];
    if (!isElement(child)) return [];
    const latex = child.getAttribute("data-latex");
    if (latex !== null) return [{ node: child, text: latex }];
    if (child.localName === "img") return [{ node: child, text: pictureOf(child.getAttribute("alt")) }];
    // The words may have it, but here the browser writes it.
    return number === undefined ? leavesOf(child) : [{ text: String(number++) }, ...leavesOf(child)];
  });
}

function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}
