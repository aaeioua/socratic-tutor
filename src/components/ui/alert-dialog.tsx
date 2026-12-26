"use client";

import * as React from "react";
import { BackCloses } from "@/components/back-closes";
import { cn } from "@/lib/utils";
import { AlertDialog as AlertDialogPrimitive } from "radix-ui";

const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
const AlertDialogCancel = AlertDialogPrimitive.Cancel;
const AlertDialogDescription = AlertDialogPrimitive.Description;

/** In the middle of the window, or on a phone at its bottom. */
function AlertDialogContent({
  className,
  children,
  onClose,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content> & {
  /** Closes it, for the phone's Back button and when another page opens. */
  onClose: () => void;
}) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
      <AlertDialogPrimitive.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-1/2 overflow-y-auto rounded-lg border bg-background p-6 shadow-lg",
          "max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:w-full max-md:max-w-none max-md:translate-0 max-md:rounded-b-none max-md:pb-0 max-md:border-x-0 max-md:border-b-0",
          className,
        )}
        {...props}
      >
        <BackCloses onClose={onClose} />
        {children}
      </AlertDialogPrimitive.Content>
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      className={cn("text-lg font-semibold wrap-anywhere", className)}
      {...props}
    />
  );
}

/** Its buttons. On a phone they stay in reach while a long text scrolls. */
function AlertDialogButtons({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap justify-end gap-2 max-md:sticky max-md:bottom-0 max-md:mt-2 max-md:bg-background max-md:py-4 max-md:*:flex-1">
      {children}
    </div>
  );
}

export {
  AlertDialog,
  AlertDialogButtons,
  AlertDialogTrigger,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
};
