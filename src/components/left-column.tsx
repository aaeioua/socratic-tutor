"use client";

import { useQuery } from "convex/react";
import { ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { hasPages } from "../../convex/kinds";
import { SignInEnds } from "@/components/access";
import { Choice } from "@/components/choice";
import { ToReview } from "@/components/review";
import { ThreadList } from "@/components/thread-list";
import { useTheme } from "@/lib/theme";
import type { Theme } from "@/lib/theme";
import { useOpenProject } from "@/lib/use-open-project";
import { cn } from "@/lib/utils";

const row = "flex items-center gap-2 rounded-md px-2.5 py-1.5 thumb:min-h-11 hover:bg-secondary aria-[current]:bg-accent";
const heading = "px-2.5 text-xs font-semibold text-muted-foreground";

const THEMES: [Theme, string][] = [
  ["auto", "Auto"],
  ["light", "Light"],
  ["dark", "Dark"],
];

export function LeftColumn() {
  const project = useOpenProject();
  const [theme, chooseTheme] = useTheme();

  return (
    <div className="flex min-h-full flex-col">
      <nav aria-label="Project" className="p-2 text-sm">
        {/* Remade for each Project, so that choosing one folds the list again. */}
        <ProjectSwitcher
          key={project?._id}
          current={project?._id}
          title={project?.name ?? "Projects"}
          startsOpen={!project}
        />
        {project && (
          <>
            <Threads project={project._id} />
            <Sources project={project._id} />
            <div className="mt-5">
              <PageLink href={`/projects/${project._id}/instructions`}>Instructions</PageLink>
              <PageLink href={`/projects/${project._id}/settings`}>Project settings</PageLink>
            </div>
          </>
        )}
      </nav>
      <div className="mt-auto p-2">
        <div className="p-2">
          <SignInEnds />
          <FailedBackup />
          <Choice name="Theme" options={THEMES} chosen={theme} onChoose={chooseTheme} />
        </div>
        <nav aria-label="App" className="mt-2 text-sm">
          <PageLink href="/settings">Settings</PageLink>
        </nav>
      </div>
    </div>
  );
}

/** There only if the last Backup failed. It leads to the Backups. */
function FailedBackup() {
  const failedAt = useQuery(api.backups.failedAt);
  if (!failedAt) return null;
  return (
    <p role="status" className="mb-4 text-xs text-destructive">
      <Link href="/settings/backups" className="underline">
        The backup of {new Date(failedAt).toLocaleString()} failed.
      </Link>{" "}
      The app tries again the next day.
    </p>
  );
}

function ProjectSwitcher(props: { current?: string; title: string; startsOpen: boolean }) {
  const projects = useQuery(api.projects.list);
  const [open, setOpen] = useState(props.startsOpen);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(row, "w-full justify-between text-base font-semibold")}
      >
        <span className="truncate">{props.title}</span>
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="border-b pb-2" aria-label="Projects">
          {projects?.map(({ _id, name }) => (
            <li key={_id}>
              <Link
                href={`/projects/${_id}`}
                aria-current={_id === props.current ? "page" : undefined}
                className={row}
              >
                <span className="truncate">{name}</span>
                <ToReview project={_id} />
              </Link>
            </li>
          ))}
          <li>
            <Link href="/new" className={cn(row, "font-medium text-primary")}>
              <Plus className="size-4" />
              New project
            </Link>
          </li>
        </ul>
      )}
    </>
  );
}

function Threads({ project }: { project: Id<"projects"> }) {
  return (
    <section className="mt-5">
      <h2 className={heading}>Threads</h2>
      <ul>
        <ThreadList project={project} row={row} />
        <li>
          <Link href={`/projects/${project}/new`} className={cn(row, "font-medium text-primary")}>
            <Plus className="size-4" />
            New thread
          </Link>
        </li>
      </ul>
    </section>
  );
}

function Sources({ project }: { project: Id<"projects"> }) {
  const sources = useQuery(api.sources.list, { project });
  const { source: current } = useParams<{ source?: string }>();

  return (
    <section className="mt-5">
      <h2 className={heading}>Sources</h2>
      <ul>
        {sources?.map((source) => (
          <li key={source._id}>
            <Link
              href={`/projects/${project}/sources/${source._id}`}
              aria-current={source._id === current ? "page" : undefined}
              className={cn(row, "justify-between")}
            >
              <span className="truncate">{source.name}</span>{" "}
              <SourceState {...source} />
            </Link>
          </li>
        ))}
        <li>
          <Link
            href={`/projects/${project}/sources/new`}
            className={cn(row, "font-medium text-primary")}
          >
            <Plus className="size-4" />
            Add a source
          </Link>
        </li>
      </ul>
    </section>
  );
}

function PageLink({ href, children }: { href: string; children: string }) {
  const path = usePathname();
  // Also at the address of a tab in it.
  const isOpen = path === href || path.startsWith(`${href}/`);

  return (
    <Link href={href} aria-current={isOpen ? "page" : undefined} className={row}>
      {children}
    </Link>
  );
}

const NAME_OF = { pdf: "PDF", markdown: "text", text: "text", web: "web page", epub: "EPUB" };

function SourceState({ kind, status, pageCount }: Pick<Doc<"sources">, "kind" | "status" | "pageCount">) {
  const words = {
    waiting: "waiting",
    reading: "reading…",
    ready: hasPages(kind) ? `${pageCount} pp.` : NAME_OF[kind],
    failed: "can't be read",
  };
  return (
    <span
      className={cn(
        "shrink-0 text-xs",
        status === "failed" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {words[status]}
    </span>
  );
}
