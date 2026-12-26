"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { NewThread } from "@/components/new-thread";
import { useLastThread } from "@/lib/use-last-thread";
import { useOpenProject } from "@/lib/use-open-project";

/** Opening a Project shows its last Thread. */
export default function ProjectPage() {
  const router = useRouter();
  const project = useOpenProject();
  const last = useLastThread(project?._id);

  useEffect(() => {
    if (project && last) router.replace(`/projects/${project._id}/threads/${last}`);
  }, [router, project, last]);

  if (!project || last !== null) return null;
  return <NewThread project={project._id} />;
}
