"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronDown, Ellipsis } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { DeleteThread } from "@/components/delete-thread";
import { RenameOutcome } from "@/components/rename-outcome";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRename } from "@/lib/use-rename";
import { cn } from "@/lib/utils";

type Listed = FunctionReturnType<typeof api.threads.list>[number];

/** The Project's Threads as list items, each with a menu to rename or delete it. Its Reviews fold into the last one. */
export function ThreadList({ project, row }: { project: Id<"projects">; row: string }) {
  const threads = useQuery(api.threads.list, { project });
  // Only the last new name can be undone, or the list would fill up with old ones.
  const [renamed, setRenamed] = useState<Id<"threads">>();

  if (!threads) return null;
  const item = (thread: Listed) => (
    <ThreadItem
      key={thread._id}
      {...thread}
      href={`/projects/${project}/threads/${thread._id}`}
      row={row}
      wasRenamedLast={thread._id === renamed}
      onRename={() => setRenamed(thread._id)}
    />
  );
  const reviews = threads.filter(({ isReview }) => isReview);
  return (
    <>
      {threads.filter(({ isReview }) => !isReview).map(item)}
      {reviews.length > 0 && <Reviews reviews={reviews} row={row} item={item} />}
    </>
  );
}

/** Folded, it still shows the Review that is open. */
function Reviews({ reviews, row, item }: { reviews: Listed[]; row: string; item: (review: Listed) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const { thread: current } = useParams<{ thread?: string }>();
  const shown = open ? reviews : reviews.filter(({ _id }) => _id === current);

  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(row, "w-full justify-between")}>
        Reviews
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {shown.length > 0 && (
        <ul aria-label="Reviews" className="ml-2.5">
          {shown.map(item)}
        </ul>
      )}
    </li>
  );
}

function ThreadItem(props: Listed & { href: string; row: string; wasRenamedLast: boolean; onRename: () => void }) {
  const { _id: thread, title, href, row, wasRenamedLast, onRename } = props;
  const { thread: current } = useParams<{ thread?: string }>();
  const rename = useMutation(api.threads.rename);
  const { draft, setDraft, save, cancel, problem, before, undo } = useRename(title, async (title) => {
    await rename({ thread, title });
    onRename();
  });
  const [deleting, setDeleting] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLInputElement>(null);
  // Whether the Learner last pressed Enter or Escape in the box, and hasn't gone elsewhere.
  const endedByKey = useRef(false);
  const isRenaming = draft !== undefined;
  const shownBefore = wasRenamedLast ? before : undefined;

  useEffect(() => {
    if (isRenaming || !endedByKey.current) return;
    endedByKey.current = false;
    // The box had the focus, and is gone.
    menuButton.current?.focus();
  }, [isRenaming]);

  return (
    <li>
      <div className="flex items-center gap-0.5">
        {draft === undefined ? (
          <Link href={href} aria-current={thread === current ? "page" : undefined} className={cn(row, "min-w-0 flex-1")}>
            <span className="truncate">{title}</span>
          </Link>
        ) : (
          <form
            className="min-w-0 flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              endedByKey.current = true;
              void save();
            }}
          >
            <input
              ref={box}
              aria-label="Name of the thread"
              autoComplete="off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => {
                endedByKey.current = false;
                void save();
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                endedByKey.current = true;
                cancel();
              }}
              aria-invalid={problem !== undefined}
              className="w-full rounded-md border border-input bg-background px-2 py-1 thumb:h-11 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
            />
          </form>
        )}
        {/* Not modal, because it may give way to a dialog, which is. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButton}
              variant="ghost"
              size="icon-xs"
              aria-label={`Rename or delete ${title}`}
              className="text-muted-foreground"
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              // Otherwise the button gets the focus, which takes it from the box or the dialog.
              if (isRenaming || deleting) event.preventDefault();
              box.current?.focus();
              box.current?.select();
            }}
          >
            <DropdownMenuItem onSelect={() => setDraft(title)}>Rename</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onSelect={() => setDeleting(true)}>
              Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {(problem ?? shownBefore) !== undefined && (
        <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-xs">
          <RenameOutcome problem={problem} before={shownBefore} undo={undo} />
        </div>
      )}
      {deleting && (
        <DeleteThread
          _id={thread}
          title={title}
          onClose={() => setDeleting(false)}
          onCloseAutoFocus={() => menuButton.current?.focus()}
        />
      )}
    </li>
  );
}
