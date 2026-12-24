"use client";

import { useQuery } from "convex/react";
import { X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The book and the Concepts, beside the Thread. */
export function RightPanel(props: { project: Id<"projects">; onClose: () => void }) {
  const sources = useQuery(api.sources.list, { project: props.project });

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
        <TabsContent value="book" className="p-6 text-muted-foreground">
          {sources?.length === 0 && "This Project has no book yet."}
          {sources && sources.length > 0 && "The app can't show the book here yet."}
        </TabsContent>
        <TabsContent value="concepts" className="p-6 text-muted-foreground">
          This Project has no Concepts yet.
        </TabsContent>
      </Tabs>
    </aside>
  );
}
