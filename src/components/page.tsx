"use client";

import { Menu as MenuIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { ReactNode } from "react";
import { BackCloses, uncoverPage } from "@/components/back-closes";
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
  // Remade for each page, so that following a link closes it.
  return <Menu key={path} />;
}

function Menu() {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open the menu"
          className="-ml-2 wide:hidden"
        >
          <MenuIcon />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        // In a box, Escape gives up what is being written there, not the menu.
        onEscapeKeyDown={(event) => event.target instanceof HTMLInputElement && event.preventDefault()}
        onClickCapture={(event) => uncoverPage(event, close)}
        // Without the fade, a change of theme shows at once here too.
        className="max-h-(--app-height,100%) w-72 overflow-y-auto bg-muted pt-10 transition-none wide:hidden"
      >
        <BackCloses onClose={close} />
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <LeftColumn />
      </SheetContent>
    </Sheet>
  );
}
