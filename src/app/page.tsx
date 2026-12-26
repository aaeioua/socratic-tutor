"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { NewProject } from "@/components/new-project";
import { Page } from "@/components/page";
import { ToReview } from "@/components/review";
import { Button } from "@/components/ui/button";

export default function ProjectsPage() {
  const projects = useQuery(api.projects.list);

  if (!projects) return null;
  if (projects.length === 0) return <NewProject />;
  return (
    <Page title="Projects">
      <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-6 py-10 max-md:px-4 max-md:py-6">
        <ul className="divide-y rounded-lg border">
          {projects.map(({ _id, name }) => (
            <li key={_id}>
              <Link
                href={`/projects/${_id}`}
                className="flex items-baseline gap-3 px-4 py-3 font-medium hover:bg-accent"
              >
                <span className="min-w-0 wrap-anywhere">{name}</span>
                <ToReview project={_id} />
              </Link>
            </li>
          ))}
        </ul>
        <Button asChild className="mt-4">
          <Link href="/new">New Project</Link>
        </Button>
      </div>
    </Page>
  );
}
