"use client";

import { useState } from "react";
import { BackCloses } from "@/components/back-closes";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { fromApp } from "@/lib/stored-file";
import { cn } from "@/lib/utils";

/** A photo of the Learner's work. Pressing it shows it over the whole window. */
export function Photo({ src, n, className }: { src: string; n: number; className?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isLarger, setIsLarger] = useState(false);
  const name = `Photo ${n}`;

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger
        aria-label={`Enlarge photo ${n}`}
        className="block rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <img src={src} alt={name} className={cn("rounded-md border bg-background object-contain", className)} />
      </SheetTrigger>
      <SheetContent side="bottom" aria-describedby={undefined} className="h-full gap-0 border-0">
        <BackCloses onClose={() => setIsOpen(false)} />
        <SheetTitle className="shrink-0 px-4 py-3 text-sm">{name}</SheetTitle>
        <div className="min-h-0 flex-1 overflow-auto bg-muted">
          <button
            type="button"
            aria-label={isLarger ? "Fit the photo to the window" : "Show the photo larger"}
            onClick={() => setIsLarger(!isLarger)}
            className={cn("block", isLarger ? "w-[250%] cursor-zoom-out" : "size-full cursor-zoom-in")}
          >
            <img src={src} alt={name} className={cn("w-full", !isLarger && "h-full object-contain")} />
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The photos that were sent with a message, by where Convex has them. */
export function SentPhotos({ urls }: { urls: string[] }) {
  return (
    <ul aria-label="Photos" className="mb-2 flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <li key={url}>
          <Photo src={fromApp("photo", url)} n={i + 1} className="h-40 max-w-full" />
        </li>
      ))}
    </ul>
  );
}
