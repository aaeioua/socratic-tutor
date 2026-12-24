"use client";

import { useQuery } from "convex/react";
import { ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOpenProject } from "@/lib/use-open-project";
import { cn } from "@/lib/utils";

export function LeftColumn() {
  const project = useOpenProject();

  return (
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
          <Section title="Threads" empty="No Threads yet" />
          <Section title="Sources" empty="No Sources yet" />
        </>
      )}
    </nav>
  );
}

function ProjectSwitcher(props: { current?: string; title: string; startsOpen: boolean }) {
  const projects = useQuery(api.projects.list);
  const [open, setOpen] = useState(props.startsOpen);
  const row = "flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-secondary";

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
                className={cn(row, "aria-[current]:bg-accent")}
              >
                <span className="truncate">{name}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/new" className={cn(row, "font-medium text-primary")}>
              <Plus className="size-4" />
              New Project
            </Link>
          </li>
        </ul>
      )}
    </>
  );
}

function Section({ title, empty }: { title: string; empty: string }) {
  return (
    <section className="mt-5 px-2.5">
      <h2 className="text-xs font-semibold text-muted-foreground">{title}</h2>
      <p className="py-1.5 text-muted-foreground">{empty}</p>
    </section>
  );
}
