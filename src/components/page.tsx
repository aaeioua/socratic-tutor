"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LeftColumn } from "@/components/left-column";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** What stands in the middle: a bar with the title, and the page under it. */
export function Page(props: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b px-4">
        <MenuButton />
        <h1 className="min-w-0 flex-1 truncate font-semibold">{props.title}</h1>
        {props.actions}
      </header>
      {props.children}
    </main>
  );
}

/** Holds the left column while the window is too narrow for it. */
function MenuButton() {
  const path = usePathname();

  return (
    // Remade for each page, so that following a link closes it.
    <Sheet key={path}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open the menu"
          className="-ml-2 wide:hidden"
        >
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        // In a box, Escape gives up what is being written there, not the menu.
        onEscapeKeyDown={(event) => event.target instanceof HTMLInputElement && event.preventDefault()}
        // Without the fade, a change of theme shows at once here too.
        className="w-72 overflow-y-auto bg-muted pt-10 transition-none wide:hidden"
      >
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <LeftColumn />
      </SheetContent>
    </Sheet>
  );
}
