"use client";

import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "../../../../convex/_generated/api";
import { NewThread } from "@/components/new-thread";
import { useOpenProject } from "@/lib/use-open-project";

/** Opening a Project shows its last Thread. A Review isn't one to come back to: the line above the Thread goes on with it. */
export default function ProjectPage() {
  const router = useRouter();
  const project = useOpenProject();
  const threads = useQuery(api.threads.list, project ? { project: project._id } : "skip");
  const last = threads?.find(({ isReview }) => !isReview)?._id;

  useEffect(() => {
    if (project && last) router.replace(`/projects/${project._id}/threads/${last}`);
  }, [router, project, last]);

  if (!project || !threads || last) return null;
  return <NewThread project={project._id} />;
}
