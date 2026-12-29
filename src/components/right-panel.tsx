"use client";

import { useQuery } from "convex/react";
import { X } from "lucide-react";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { hasPages } from "../../convex/kinds";
import { BackCloses, uncoverPage } from "@/components/back-closes";
import { Book } from "@/components/book";
import { Concepts } from "@/components/concepts";
import { EpubBook } from "@/components/epub-book";
import { RemovedCitation } from "@/components/removed-citation";
import { SavedPage } from "@/components/saved-page";
import { AddSource } from "@/components/started-goal";
import { TextBook } from "@/components/text-book";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePanel } from "@/lib/reader";
import type { ChapterShown, Cited, usePlace } from "@/lib/reader";

/** Which tab is open, and in the second the Chapter it is about, if only one, and the chosen Concept, which may be being edited. */
export type Shown = {
  tab: "book" | "concepts";
  chapter?: ChapterShown;
  concept?: Id<"concepts">;
  isEditing?: boolean;
  /** The Concept was opened from its mark in the book, and going back leads there. */
  isFromBook?: boolean;
};

/** The book and the Concepts, beside the Thread. */
export function RightPanel(props: {
  project: Id<"projects">;
  place: ReturnType<typeof usePlace>;
  shown: Shown;
  /** The Citation that the book was last opened by. */
  cited?: Cited;
  onShow: (shown: Shown) => void;
  onClose: () => void;
}) {
  const { place, shown, cited, onShow } = props;
  const sources = useQuery(api.sources.list, { project: props.project });
  const readable = sources?.filter(({ status }) => status !== "failed");
  const book = readable?.find(({ _id }) => _id === place.book) ?? readable?.[0];
  const removed = cited && sources && !sources.some(({ _id }) => _id === cited.source) ? cited : undefined;
  const { openBook } = usePanel();
  const isOverBook = shown.isFromBook === true && shown.tab === "concepts";
  const backToBook = () => onShow({ tab: "book" });

  // The keyboard goes on from the mark that was pressed.
  useEffect(() => {
    if (!isOverBook) return;
    const pressed = document.activeElement;
    return () => {
      if (pressed instanceof HTMLElement && document.activeElement === document.body) pressed.focus({ preventScroll: true });
    };
  }, [isOverBook]);

  return (
    <aside
      aria-label="Book and Concepts"
      onClickCapture={(event) => uncoverPage(event, props.onClose)}
      className="fixed inset-0 z-10 bg-muted md:static md:w-[46%] md:max-w-3xl md:shrink-0 md:border-l"
    >
      <BackCloses onClose={props.onClose} />
      {isOverBook && <BackCloses onClose={backToBook} />}
      <Tabs
        value={shown.tab}
        onValueChange={(tab) => onShow({ ...shown, tab: tab === "concepts" ? "concepts" : "book" })}
        className="h-full gap-0"
      >
        <div className="flex min-h-14 items-center justify-between border-b bg-background px-3">
          <TabsList>
            <TabsTrigger value="book">Book</TabsTrigger>
            <TabsTrigger value="concepts">Concepts</TabsTrigger>
          </TabsList>
          <Button variant="ghost" size="icon" aria-label="Close the panel" onClick={props.onClose}>
            <X />
          </Button>
        </div>
        <div className="relative min-h-0 flex-1">
          <TabsContent
            value="book"
            // It stays as it is under a Concept that was opened from it, with its place, its size and what was chosen there.
            forceMount={shown.isFromBook || undefined}
            className="absolute inset-0 data-[state=inactive]:invisible"
          >
            {removed && (
              <div className="h-full space-y-4 overflow-y-auto bg-background p-6">
                <RemovedCitation sentence={removed.sentence} />
                {book && (
                  <Button variant="outline" onClick={() => openBook(book._id)}>
                    Open {book.name}
                  </Button>
                )}
              </div>
            )}
            {book?.page && !removed && (
              <SavedPage
                key={book._id}
                source={book._id}
                name={book.name}
                origin={book.page}
                isReady={book.status === "ready"}
                place={place.pages[book._id] ?? 1}
                cited={cited?.source === book._id ? cited : undefined}
                onMove={(at) => place.turnTo(book._id, at)}
              />
            )}
            {book?.kind === "epub" && !removed && (
              <EpubBook
                key={book._id}
                source={book._id}
                name={book.name}
                isReady={book.status === "ready"}
                place={place.pages[book._id] ?? 1}
                cited={cited?.source === book._id ? cited : undefined}
                onMove={(at) => place.turnTo(book._id, at)}
              />
            )}
            {book && !book.page && book.kind !== "epub" && !removed && !hasPages(book.kind) && (
              <TextBook
                key={book._id}
                source={book._id}
                name={book.name}
                // It gets there all at once, so there is nothing to show before.
                pieceCount={book.status === "ready" ? book.pageCount : undefined}
                place={place.pages[book._id] ?? 1}
                cited={cited?.source === book._id ? cited : undefined}
                onMove={(at) => place.turnTo(book._id, at)}
              />
            )}
            {book && !removed && hasPages(book.kind) && (
              <Book
                key={book._id}
                source={book._id}
                name={book.name}
                pageCount={book.pageCount}
                page={place.pages[book._id] ?? 1}
                cited={cited?.source === book._id ? cited : undefined}
                onTurn={(page) => place.turnTo(book._id, page)}
              />
            )}
            {sources && !book && !removed && (
              <div className="space-y-4 p-6">
                <p className="text-muted-foreground">
                  {sources.length === 0
                    ? "This Project has no book yet."
                    : "This Project's book can't be read. Choose it under Sources to see why."}
                </p>
                {sources.length === 0 && <AddSource project={props.project} />}
              </div>
            )}
          </TabsContent>
          <TabsContent
            value="concepts"
            data-concepts-scroller
            // The room for a scroll bar is kept, so that the map has its width from the start.
            className="absolute inset-0 overflow-y-auto [scrollbar-gutter:stable] bg-background p-6 max-md:p-4"
          >
            {readable && (
              <Concepts
                project={props.project}
                sources={readable}
                chapter={shown.chapter}
                chosen={shown.concept}
                isEditing={shown.isEditing === true}
                backTo={shown.isFromBook ? "The book" : undefined}
                onChoose={(concept) => (concept || !shown.isFromBook ? onShow({ ...shown, concept, isEditing: false }) : backToBook())}
                onEdit={(isEditing) => onShow({ ...shown, isEditing })}
                onShowAll={() => onShow({ tab: "concepts" })}
              />
            )}
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
