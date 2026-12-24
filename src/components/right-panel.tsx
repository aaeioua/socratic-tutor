"use client";

import { useQuery } from "convex/react";
import { X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Book } from "@/components/book";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { usePlace } from "@/lib/reader";

/** The book and the Concepts, beside the Thread. */
export function RightPanel(props: {
  project: Id<"projects">;
  place: ReturnType<typeof usePlace>;
  onClose: () => void;
}) {
  const { place } = props;
  const sources = useQuery(api.sources.list, { project: props.project });
  const readable = sources?.filter(({ status }) => status !== "failed");
  const book = readable?.find(({ _id }) => _id === place.book) ?? readable?.[0];

  return (
    <aside
      aria-label="Book and Concepts"
      className="fixed inset-0 z-10 bg-muted md:static md:w-[46%] md:max-w-3xl md:shrink-0 md:border-l"
    >
      <Tabs defaultValue="book" className="h-full gap-0">
        <div className="flex min-h-14 items-center justify-between border-b bg-background px-3">
          <TabsList>
            <TabsTrigger value="book">Book</TabsTrigger>
            <TabsTrigger value="concepts">Concepts</TabsTrigger>
          </TabsList>
          <Button variant="ghost" size="icon" aria-label="Close the panel" onClick={props.onClose}>
            <X />
          </Button>
        </div>
        <TabsContent value="book" className="min-h-0">
          {book && (
            <Book
              key={book._id}
              source={book._id}
              name={book.name}
              page={place.pages[book._id] ?? 1}
              onTurn={(page) => place.turnTo(book._id, page)}
            />
          )}
          {sources && !book && (
            <p className="p-6 text-muted-foreground">
              {sources.length === 0
                ? "This Project has no book yet."
                : "This Project's book can't be read. Choose it under Sources to see why."}
            </p>
          )}
        </TabsContent>
        <TabsContent value="concepts" className="p-6 text-muted-foreground">
          This Project has no Concepts yet.
        </TabsContent>
      </Tabs>
    </aside>
  );
}
